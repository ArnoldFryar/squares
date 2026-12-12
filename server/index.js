import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';
import { initDb, query, tx } from './db.js';
import { loadUser, requireUser, requireOwner, setSession, clearSession, hashPassword, verifyPassword, normEmail, validEmail, isOwnerEmail, rateLimit, makeResetToken, readResetToken, checkSigned } from './auth.js';
import { emailEnabled, sendEmail } from './email.js';
import { billing, freeBoardsLeft, activationForNewPool, createCheckout, confirmSession, settleSession, parseWebhook } from './billing.js';
import { LEAGUES, listGames, fetchEvent, hasScoresKey } from './scores.js';
import { slugify, playerKey, hashToken } from './logic.js';
import { SCORING_FORMATS, defaultPayouts } from '../shared/scoring.js';
import { captureSignupSource, clearSignupSource, readSignupSource } from './signup-source.js';
import { runEmailJobs, sendAnnouncementEmails, isEmail, unsubValue } from './alerts.js';

import { TYPES, prizes, slotCount } from '../shared/games.js';
import { readConfig, drawFor, resultsFor, scorePeriods, prizePeriods } from './games/index.js';
import { check, entriesFor, locked, questionsFor, saveQuestions } from './games/props.js';
import { installGuides } from './games/guides.js';
import { adminGames, publicGames, partyBoards } from './games/routes.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
// Stripe webhooks need the raw body, so this route comes before the JSON parser.
app.post('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  let event;
  try {
    event = parseWebhook(req.body, req.headers['stripe-signature']);
  } catch (err) {
    return res.status(400).send(`Webhook error: ${err.message}`);
  }
  if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
    const r = await settleSession(event.data.object);
    if (r?.newlyActivated) await audit({ query }, r.poolId, 'billing', 'activated', { via: 'webhook' });
    // A board filled before payment draws as soon as it is paid for.
    if (r?.slug && ((await tx(q => autoDrawIfFull(q, r.poolId))) || r.newlyActivated)) notify(r.slug);
  }
  res.json({ received: true });
});

app.use(express.json({ limit: '100kb' }));
app.use(loadUser);

const bus = new EventEmitter();
bus.setMaxListeners(0);
const notify = (slug) => bus.emit('change', slug);

const STATUSES = ['open', 'locked', 'live', 'final'];
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const cleanText = (v, max = 60) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);
// Like cleanText, but keeps line breaks (at most one blank line in a row).
const cleanMessage = (v, max = 500) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, '')
  .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const ANNOUNCE_MAX = 500;
// Emailed announcements allowed per board per day, so update emails stay rare enough to be read.
const ANNOUNCE_EMAILS_PER_DAY = 3;

async function audit(q, poolId, actor, action, detail = null) {
  await q.query('INSERT INTO audit (pool_id, actor, action, detail) VALUES ($1,$2,$3,$4::jsonb)', [
    poolId, actor, action, detail ? JSON.stringify(detail) : null,
  ]);
}

// Writes a fresh random draw and locks an open board. The drawn_at check makes it safe to call twice.
async function applyDraw(q, poolId, actor) {
  const pool = await lockPool(q, poolId);
  if (!pool || pool.drawn_at || pool.game_type === 'props') return false;
  const d = drawFor(pool);
  const { rows } = await q.query(
    `UPDATE pools SET row_digits=$2::jsonb, col_digits=$3::jsonb, draw_seed=$4, drawn_at=now(), slot_map=$5::jsonb,
       status = CASE WHEN status='open' THEN 'locked' ELSE status END WHERE id=$1 AND drawn_at IS NULL RETURNING id`,
    [poolId, JSON.stringify(d.rows), JSON.stringify(d.cols), d.seed, JSON.stringify(d.slots)],
  );
  if (!rows.length) return false;
  await audit(q, poolId, actor, 'draw_numbers', { rows: d.rows, cols: d.cols, slots: d.slots, seed: d.seed });
  return true;
}

// Boards with auto-draw on draw their numbers the moment the last slot is claimed.
async function autoDrawIfFull(q, poolId) {
  const { rows } = await q.query(
    `SELECT p.auto_draw, p.activated, p.drawn_at, p.game_type, p.config, (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id) AS claimed
     FROM pools p WHERE p.id = $1 FOR UPDATE`,
    [poolId],
  );
  const p = rows[0];
  if (!p || !p.auto_draw || !p.activated || p.drawn_at || !slotCount(p) || p.claimed < slotCount(p)) return false;
  return applyDraw(q, poolId, 'auto draw');
}

async function getPool(slug) {
  const { rows } = await query('SELECT * FROM pools WHERE slug = $1', [slug]);
  return rows[0] || null;
}

const contactKey = (contact) => contact.trim().toLowerCase();

async function loadPoolBundle(pool, { admin = false } = {}) {
  const props = pool.game_type === 'props';
  const [sq, sc, an, questions, party] = await Promise.all([
    props ? entriesFor({ query }, pool.id).then(rows => ({ rows })) :
    query('SELECT * FROM squares WHERE pool_id = $1 ORDER BY idx', [pool.id]),
    query('SELECT * FROM scores WHERE pool_id = $1', [pool.id]),
    query('SELECT * FROM announcements WHERE pool_id = $1 ORDER BY created_at DESC, id DESC LIMIT 10', [pool.id]),
    props ? questionsFor({ query }, pool.id) : [],
    partyBoards(pool.party_slug),
  ]);
  const active = an.rows.find((a) => !a.cleared_at);
  const squares = sq.rows;
  const summary = resultsFor(pool, squares, sc.rows, questions);
  const out = {
    pool: {
      slug: pool.slug,
      name: pool.name,
      league: pool.league,
      espnEventId: pool.espn_event_id,
      gameTime: pool.game_time,
      home: { id: pool.home_id, name: pool.home_team, abbr: pool.home_abbr, color: pool.home_color },
      away: { id: pool.away_id, name: pool.away_team, abbr: pool.away_abbr, color: pool.away_color },
      priceCents: pool.price_cents,
      maxPerPlayer: pool.max_per_player,
      payouts: pool.payouts,
      scoringFormat: pool.scoring_format,
      periods: prizePeriods(pool),
      gameType: pool.game_type, slotCount: slotCount(pool), slotMap: pool.slot_map,
      config: pool.config, configLocked: pool.config_locked, award: pool.award,
      partySlug: pool.party_slug, party,
      ...(props && admin ? { scores: sc.rows, scorePeriods: scorePeriods(pool) } : {}),
      status: props && pool.status === 'open' && locked(pool) ? 'locked' : pool.status,
      rowDigits: pool.row_digits,
      colDigits: pool.col_digits,
      drawnAt: pool.drawn_at,
      drawSeed: pool.drawn_at ? pool.draw_seed : null,
      notes: pool.notes,
      paymentInfo: pool.payment_info,
      game: pool.game_state,
      createdAt: pool.created_at,
      activated: pool.activated,
      activation: pool.activation,
      autoDraw: pool.auto_draw,
      announcement: active ? { id: active.id, body: active.body, author: active.author, at: active.created_at } : null,
      ...(admin ? { emailWinners: pool.email_winners } : {}),
    },
    squares: props && !admin && !summary.closed ? [] : squares.map((s) =>
      admin
        ? { idx: s.idx, name: s.player_name, key: s.player_key, contact: s.contact, paid: s.paid, claimedAt: s.claimed_at }
        : { idx: s.idx, name: s.player_name },
    ),
    summary,
  };
  if (admin) {
    const { rows } = await query('SELECT at, actor, action, detail FROM audit WHERE pool_id = $1 ORDER BY at DESC, id DESC LIMIT 300', [pool.id]);
    out.audit = rows;
    if (pool.drawn_at) out.pool.canResetDraw = await canResetDraw({ query }, pool);
    const players = new Map();
    for (const s of squares) {
      // Legacy boards may have multiple contacts under one name.
      const group = JSON.stringify([s.player_key, contactKey(s.contact)]);
      const p = players.get(group) || { key: s.player_key, name: s.player_name, contact: s.contact, squares: 0, paid: 0 };
      p.squares += 1;
      if (s.paid) p.paid += 1;
      players.set(group, p);
    }
    out.players = [...players.values()].sort((a, b) => a.name.localeCompare(b.name));
    const subscribed = new Set(squares.filter((s) => s.updates_ok && isEmail(s.contact)).map((s) => s.player_key));
    out.announcements = {
      subscribers: subscribed.size,
      emailsLeftToday: Math.max(0, ANNOUNCE_EMAILS_PER_DAY - (await emailedAnnouncementsToday(pool.id))),
      history: an.rows.map((a) => ({ id: a.id, body: a.body, at: a.created_at, emailed: a.emailed, cleared: !!a.cleared_at })),
    };
  }
  return out;
}

publicGames(app, { audit, notify, cleanText });

// ---------- Public API ----------
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/config', async (req, res) => {
  const u = req.user;
  res.json({
    leagues: Object.entries(LEAGUES).map(([id, l]) => ({ id, label: l.label, periods: l.periods })),
    liveScores: hasScoresKey(),
    emailReset: emailEnabled(),
    emailAlerts: emailEnabled(),
    billing: { enabled: billing.enabled, priceCents: billing.priceCents, freeBoards: billing.freeBoards, testMode: billing.testMode },
    user: u ? { id: u.id, email: u.email, name: u.name, isOwner: u.is_owner, freeBoardsLeft: u.is_owner ? null : await freeBoardsLeft(u.id) } : null,
  });
});

app.get('/api/pools/:slug', async (req, res) => {
  const pool = await getPool(req.params.slug);
  if (!pool) return bad(res, 'Pool not found', 404);
  res.json(await loadPoolBundle(pool));
});

app.get('/api/pools/:slug/stream', async (req, res) => {
  const pool = await getPool(req.params.slug);
  if (!pool) return bad(res, 'Pool not found', 404);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  const onChange = (slug) => {
    if (slug === pool.slug) res.write(`event: change\ndata: ${Date.now()}\n\n`);
  };
  bus.on('change', onChange);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    clearInterval(ping);
    bus.off('change', onChange);
  });
});

app.get('/api/demo/qr.svg', async (req, res) => {
  const url = `${req.protocol}://${req.get('host')}/demo`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0b1220', light: '#ffffff' } });
  res.type('image/svg+xml').send(svg);
});

app.get('/api/pools/:slug/qr.svg', async (req, res) => {
  const pool = await getPool(req.params.slug);
  if (!pool) return bad(res, 'Pool not found', 404);
  const route = req.query.party && pool.party_slug ? '/g/' + pool.party_slug : '/p/' + pool.slug;
  const url = `${req.protocol}://${req.get('host')}${route}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0b1220', light: '#ffffff' } });
  res.type('image/svg+xml').send(svg);
});

async function emailedAnnouncementsToday(poolId) {
  const { rows } = await query(
    `SELECT COUNT(*)::int AS n FROM audit WHERE pool_id = $1 AND action = 'announcement'
       AND (detail->>'email')::boolean AND at > now() - interval '24 hours'`,
    [poolId],
  );
  return rows[0].n;
}

// Stops commissioner update emails for one player on one board. Works from the email's
// unsubscribe page and from mail apps' one-click unsubscribe (which posts to the same URL).
app.post('/api/pools/:slug/unsubscribe', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
  const key = String(req.query.k ?? req.body?.k ?? '');
  const token = String(req.query.t ?? req.body?.t ?? '');
  const pool = await getPool(req.params.slug);
  if (!pool || !key || !checkSigned(unsubValue(pool.id, key), token)) return bad(res, 'This unsubscribe link is not valid.', 400);
  const { rows } = await query(
    `UPDATE ${pool.game_type === 'props' ? 'prop_entries' : 'squares'} SET updates_ok = false WHERE pool_id = $1 AND player_key = $2 AND updates_ok RETURNING player_name`,
    [pool.id, key],
  );
  if (rows.length) await audit({ query }, pool.id, rows[0].player_name, 'unsubscribe', { player: rows[0].player_name });
  res.json({ ok: true, pool: pool.name });
});

app.post('/api/pools/:slug/claim', async (req, res) => {
  const name = cleanText(req.body?.name, 40);
  const contact = cleanText(req.body?.contact, 80);
  const updatesOk = req.body?.updates === true && isEmail(contact);
  const indices = [...new Set(Array.isArray(req.body?.indices) ? req.body.indices.map(Number) : [])];
  if (!name) return bad(res, 'Enter your name');
  if (!indices.length) return bad(res, 'Pick at least one square');
  const key = playerKey(name);
  try {
    const claims = await tx(async (q) => {
      const { rows } = await q.query('SELECT * FROM pools WHERE slug = $1 FOR UPDATE', [req.params.slug]);
      const pool = rows[0];
      if (!pool) throw Object.assign(new Error('Pool not found'), { status: 404 });
      if (!pool.activated) throw new Error("This board isn't active yet. The commissioner needs to finish setting it up.");
      if (pool.drawn_at || pool.status !== 'open') throw new Error('This board is locked. Ask the commissioner for help.');
      check(indices.every(i => Number.isInteger(i) && i >= 0 && i < slotCount(pool)), 'Choose available slots.');
      const taken = await q.query('SELECT idx FROM squares WHERE pool_id = $1 AND idx = ANY($2::smallint[])', [pool.id, indices]);
      if (taken.rows.length) {
        const list = taken.rows.map((r) => r.idx).join(', ');
        throw Object.assign(new Error(`Someone just grabbed square${taken.rows.length > 1 ? 's' : ''} ${list}. Pick again.`), { status: 409 });
      }
      const { rows: existing } = await q.query(
        'SELECT claim_token, contact FROM squares WHERE pool_id=$1 AND player_key=$2', [pool.id, key],
      );
      // Recognize returning guests by a private token already stored on their device.
      if (existing.length) {
        const proof = hashToken(req.body.previousToken || '');
        const sameGuest = existing.some((s) => s.claim_token === proof && contactKey(s.contact) === contactKey(contact));
        if (!sameGuest) throw new Error('That name is taken. Add a last initial or use your original device and contact.');
      }
      if (pool.max_per_player > 0) {
        const have = existing.length;
        if (have + indices.length > pool.max_per_player) {
          throw new Error(`Limit is ${pool.max_per_player} squares per player. You have ${have}.`);
        }
      }
      const out = [];
      for (const idx of indices) {
        const token = crypto.randomBytes(16).toString('base64url');
        await q.query(
          'INSERT INTO squares (pool_id, idx, player_name, player_key, contact, claim_token, updates_ok) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [pool.id, idx, name, key, contact, hashToken(token), updatesOk],
        );
        out.push({ idx, token });
      }
      // Opting in (or out) on a new claim applies to all of this player's squares on the board.
      if (contact) await q.query('UPDATE squares SET updates_ok = $3 WHERE pool_id = $1 AND player_key = $2 AND lower(trim(contact)) = $4', [pool.id, key, updatesOk, contactKey(contact)]);
      await freezeConfig(q, pool);
      await audit(q, pool.id, name, 'claim', { squares: indices });
      await autoDrawIfFull(q, pool.id);
      return out;
    });
    notify(req.params.slug);
    res.json({ claims });
  } catch (err) {
    if (err.code === '23505') return bad(res, 'One of those squares was just taken. Pick again.', 409);
    bad(res, err.message, err.status || 400);
  }
});

app.post('/api/pools/:slug/release', async (req, res) => {
  const idx = Number(req.body?.idx);
  const token = String(req.body?.token || '');
  const pool = await getPool(req.params.slug);
  if (!pool) return bad(res, 'Pool not found', 404);
  const released = await tx(async (q) => {
    const current = await lockPool(q, pool.id);
    if (!current || current.status !== 'open' || current.drawn_at) return false;
    const { rows } = await q.query(
      'DELETE FROM squares WHERE pool_id = $1 AND idx = $2 AND claim_token = $3 AND paid = false RETURNING player_name',
      [pool.id, idx, hashToken(token)],
    );
    if (!rows.length) return false;
    await audit(q, pool.id, rows[0].player_name, 'release', { square: idx });
    return true;
  });
  if (!released) return bad(res, 'Could not release that square. It may be paid or the board may be locked.', 403);
  notify(pool.slug);
  res.json({ ok: true });
});

// ---------- Admin API ----------
// ---------- Accounts ----------
async function afterLogin(req, res, user) {
  // OWNER_EMAIL is the source of truth for who the owner is.
  const owner = isOwnerEmail(user.email);
  if (user.is_owner !== owner) await query('UPDATE users SET is_owner = $2 WHERE id = $1', [user.id, owner]);
  user.is_owner = owner;
  if (user.is_owner) await query('UPDATE pools SET owner_id = $1 WHERE owner_id IS NULL', [user.id]);
  await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  setSession(req, res, user);
}

app.post('/api/auth/signup', async (req, res) => {
  if (!rateLimit(req, 'signup', 10, 60 * 60 * 1000)) return bad(res, 'Too many signups from here. Try again later.', 429);
  const email = normEmail(req.body?.email);
  const name = cleanText(req.body?.name, 60);
  const password = String(req.body?.password || '');
  if (!validEmail(email)) return bad(res, 'Enter a valid email');
  if (password.length < 8) return bad(res, 'Password must be at least 8 characters');
  if (password.length > 200) return bad(res, 'Password is too long');
  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length) return bad(res, 'An account with that email already exists. Try logging in.', 409);
  const { rows } = await query(
    'INSERT INTO users (email, name, password_hash, is_owner, signup_source) VALUES ($1,$2,$3,$4,$5) RETURNING id, email, name, pw_version, is_owner',
    [email, name, hashPassword(password), isOwnerEmail(email), readSignupSource(req)],
  );
  await afterLogin(req, res, rows[0]);
  clearSignupSource(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/login', async (req, res) => {
  if (!rateLimit(req, 'login', 15, 15 * 60 * 1000)) return bad(res, 'Too many attempts. Try again in a few minutes.', 429);
  const email = normEmail(req.body?.email);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  if (!user || !verifyPassword(req.body?.password, user.password_hash)) return bad(res, 'Wrong email or password', 401);
  await afterLogin(req, res, user);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

app.post('/api/auth/password', requireUser, async (req, res) => {
  const next = String(req.body?.next || '');
  if (next.length < 8) return bad(res, 'New password must be at least 8 characters');
  const { rows } = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  if (!verifyPassword(req.body?.current, rows[0].password_hash)) return bad(res, 'Current password is wrong', 401);
  const r = await query(
    'UPDATE users SET password_hash = $2, pw_version = pw_version + 1 WHERE id = $1 RETURNING id, pw_version',
    [req.user.id, hashPassword(next)],
  );
  setSession(req, res, r.rows[0]);
  res.json({ ok: true });
});

const SITE_URL = (process.env.SITE_URL || 'https://www.gotsquares.com').replace(/\/$/, '');
const resetLink = (user) => `${SITE_URL}/reset?token=${makeResetToken(user)}`;

// Always answers the same way whether or not the account exists, so emails can't be probed.
app.post('/api/auth/forgot', async (req, res) => {
  if (!emailEnabled()) return bad(res, 'Email resets are not available yet. Contact us and we will reset it for you.', 503);
  if (!rateLimit(req, 'forgot', 5, 60 * 60 * 1000)) return bad(res, 'Too many reset requests. Try again later.', 429);
  const email = normEmail(req.body?.email);
  if (!validEmail(email)) return bad(res, 'Enter a valid email');
  const { rows } = await query('SELECT id, email, pw_version FROM users WHERE email = $1', [email]);
  if (rows[0]) {
    const link = resetLink(rows[0]);
    await sendEmail({
      to: rows[0].email,
      subject: 'Reset your GotSquares password',
      text: `Someone asked to reset the password for your GotSquares account.\n\nReset it here (the link works for 1 hour):\n${link}\n\nIf this wasn't you, ignore this email. Your password stays the same.`,
      html: `<p>Someone asked to reset the password for your GotSquares account.</p><p><a href="${link}">Reset your password</a> (the link works for 1 hour).</p><p>If this wasn't you, ignore this email. Your password stays the same.</p>`,
    }).catch((err) => console.warn('[forgot]', err.message));
  }
  res.json({ ok: true });
});

app.post('/api/auth/reset', async (req, res) => {
  if (!rateLimit(req, 'reset', 10, 15 * 60 * 1000)) return bad(res, 'Too many attempts. Try again in a few minutes.', 429);
  const t = readResetToken(req.body?.token);
  const password = String(req.body?.password || '');
  if (!t) return bad(res, 'This reset link is invalid or has expired. Ask for a new one.', 400);
  if (password.length < 8) return bad(res, 'Password must be at least 8 characters');
  if (password.length > 200) return bad(res, 'Password is too long');
  const { rows } = await query(
    'UPDATE users SET password_hash = $3, pw_version = pw_version + 1 WHERE id = $1 AND pw_version = $2 RETURNING *',
    [t.uid, t.v, hashPassword(password)],
  );
  if (!rows.length) return bad(res, 'This reset link has already been used. Ask for a new one.', 400);
  await afterLogin(req, res, rows[0]);
  res.json({ ok: true });
});

app.patch('/api/auth/profile', requireUser, async (req, res) => {
  await query('UPDATE users SET name = $2 WHERE id = $1', [req.user.id, cleanText(req.body?.name, 60)]);
  res.json({ ok: true });
});

// ---------- Owner ----------
app.get('/api/owner/overview', requireUser, requireOwner, async (_req, res) => {
  const users = await query(`
    SELECT u.id, u.email, u.name, u.is_owner, u.created_at, u.last_login_at, u.signup_source,
      (SELECT COUNT(*)::int FROM pools p WHERE p.owner_id = u.id) AS boards,
      (SELECT COALESCE(SUM(amount_cents),0)::int FROM payments pm WHERE pm.user_id = u.id AND pm.status = 'paid') AS paid_cents
    FROM users u ORDER BY u.created_at DESC`);
  const totals = await query(`
    SELECT
      (SELECT COUNT(*)::int FROM users) AS users,
      (SELECT COUNT(*)::int FROM pools) AS boards,
      (SELECT COUNT(*)::int FROM pools WHERE activation = 'paid') AS paid_boards,
      (SELECT COALESCE(SUM(amount_cents),0)::int FROM payments WHERE status = 'paid') AS revenue_cents,
      (SELECT COALESCE(SUM(amount_cents),0)::int FROM payments WHERE status = 'paid' AND paid_at > now() - interval '30 days') AS revenue_30d_cents`);
  const payments = await query(`
    SELECT pm.amount_cents, pm.status, pm.created_at, pm.paid_at, u.email, p.name AS pool_name, p.game_type
    FROM payments pm LEFT JOIN users u ON u.id = pm.user_id LEFT JOIN pools p ON p.id = pm.pool_id
    ORDER BY pm.created_at DESC LIMIT 50`);
  res.json({ totals: totals.rows[0], users: users.rows, payments: payments.rows, billing });
});

app.post('/api/owner/users/:id/reset-password', requireUser, requireOwner, async (req, res) => {
  const temp = crypto.randomBytes(6).toString('base64url');
  const { rows } = await query(
    'UPDATE users SET password_hash = $2, pw_version = pw_version + 1 WHERE id = $1 RETURNING email',
    [Number(req.params.id), hashPassword(temp)],
  );
  if (!rows.length) return bad(res, 'User not found', 404);
  res.json({ email: rows[0].email, tempPassword: temp });
});

app.post('/api/owner/users/:id/reset-link', requireUser, requireOwner, async (req, res) => {
  const { rows } = await query('SELECT id, email, pw_version FROM users WHERE id = $1', [Number(req.params.id)]);
  if (!rows.length) return bad(res, 'User not found', 404);
  res.json({ email: rows[0].email, link: resetLink(rows[0]) });
});

app.use('/api/admin', requireUser);

app.get('/api/admin/games', async (req, res) => {
  const league = String(req.query.league || 'nfl');
  const day = req.query.day ? String(req.query.day).replace(/[^0-9-]/g, '').slice(0, 10) : '';
  const tz = req.query.tz ? String(req.query.tz).slice(0, 64) : 'America/New_York';
  try {
    res.json({ games: await listGames(league, { day, tz }), tz });
  } catch (err) {
    bad(res, err.code === 'PLAN' ? err.message : `Could not load schedule: ${err.message}`, err.code === 'PLAN' ? 402 : 502);
  }
});

adminGames(app, { editPool, audit, adminPool });

app.get('/api/admin/pools', async (req, res) => {
  const all = req.user.is_owner && req.query.all === '1';
  const { rows } = await query(`
    SELECT p.*, u.email AS owner_email,
      (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id) +
      (SELECT COUNT(*)::int FROM prop_entries e WHERE e.pool_id=p.id) AS claimed,
      (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id AND s.paid) + (SELECT COUNT(*)::int FROM prop_entries e WHERE e.pool_id=p.id AND e.paid) AS paid
    FROM pools p LEFT JOIN users u ON u.id = p.owner_id
    ${all ? '' : 'WHERE p.owner_id = $1'}
    ORDER BY COALESCE(p.game_time, p.created_at) DESC`, all ? [] : [req.user.id]);
  res.json({
    pools: rows.map((p) => ({
      slug: p.slug,
      name: p.name,
      gameType: p.game_type, slotCount: slotCount(p), partySlug: p.party_slug,
      league: p.league,
      status: listStatus(p),
      gameTime: p.game_time,
      home: { name: p.home_team, abbr: p.home_abbr, color: p.home_color },
      away: { name: p.away_team, abbr: p.away_abbr, color: p.away_color },
      priceCents: p.price_cents,
      claimed: p.claimed,
      paid: p.paid,
      game: p.game_state,
      activated: p.activated,
      ownerEmail: all ? p.owner_email : undefined,
    })).sort((a, b) => (a.status === 'expired') - (b.status === 'expired')),
  });
});

// A board that never drew before its game ended shows as expired in the list, below active boards.
const EXPIRE_AFTER_MS = 12 * 60 * 60 * 1000;
function listStatus(p) {
  if (p.game_type === 'props') return locked(p) && p.status === 'open' ? 'locked' : p.status;
  const over = p.game_state?.state === 'post'
    || (p.game_time && new Date(p.game_time).getTime() < Date.now() - EXPIRE_AFTER_MS);
  return p.status === 'open' && !p.drawn_at && over ? 'expired' : p.status;
}

function readPayouts(body, league, format, fallback = defaultPayouts(league, format), type = 'squares') {
  const src = body?.payouts || fallback;
  return Object.fromEntries(prizePeriods({ game_type: type, league, scoring_format: format }).map((p) => [p, Math.max(0, Math.min(100, Number(src[p]) || 0))]));
}

app.post('/api/admin/pools', async (req, res) => {
  const b = req.body || {};
  const name = cleanText(b.name, 80);
  if (!name) return bad(res, 'Give the pool a name');
  const league = Object.hasOwn(LEAGUES, b.league) ? b.league : 'nfl';
  const home = b.home || {};
  const away = b.away || {};
  if (!cleanText(home.name) || !cleanText(away.name)) return bad(res, 'Both teams are required');
  const format = b.scoringFormat ?? 'standard';
  if (typeof format !== 'string' || !Object.hasOwn(SCORING_FORMATS, format)) return bad(res, 'Choose a scoring format');
  if (league === 'ncaab' && format === 'overtime') return bad(res, 'College basketball uses halftime and final scoring.');
  const type = b.gameType ?? 'squares';
  let config = readConfig(type, b.config);
  const questions = config.questions;
  if (questions) config = { revision: crypto.randomUUID() };
  const payouts = readPayouts(b, league, format, prizes[type], type);
  if (Object.values(payouts).reduce((total, pct) => total + pct, 0) > 100) return bad(res, 'Payouts add up to more than 100%');
  const slug = slugify(name);
  const color = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : null);
  const gameDate = b.gameTime ? new Date(b.gameTime) : null;
  if (gameDate && !Number.isFinite(gameDate.getTime())) return bad(res, 'Enter a valid game time');
  const activation = await tx(async (q) => {
    let party = null;
    if (b.partyFrom) {
      const source = (await q.query('SELECT * FROM pools WHERE slug=$1 AND owner_id=$2 FOR UPDATE', [b.partyFrom, req.user.id])).rows[0];
      check(source && source.league === league && source.espn_event_id === (b.espnEventId || null)
        && source.home_team === home.name && source.away_team === away.name
        && Number(source.game_time) === Number(gameDate), 'Use the original party matchup.');
      party = source.party_slug || crypto.randomBytes(12).toString('hex');
      if (!source.party_slug) await q.query('UPDATE pools SET party_slug=$1 WHERE id=$2', [party, source.id]);
    }
    const act = await activationForNewPool(req.user, q.query);
    const { rows } = await q.query(
      `INSERT INTO pools (slug, name, league, espn_event_id, game_time, home_team, home_abbr, home_color,
         away_team, away_abbr, away_color, price_cents, max_per_player, payouts, notes, payment_info,
         owner_id, activated, activation, scoring_format, auto_draw, game_type, config, party_slug, home_id, away_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,$24,$25,$26) RETURNING id`,
      [
        slug, name, league, b.espnEventId ? String(b.espnEventId).slice(0, 20) : null,
        gameDate?.toISOString() ?? null,
        cleanText(home.name), cleanText(home.abbr || home.name, 5).toUpperCase(), color(home.color),
        cleanText(away.name), cleanText(away.abbr || away.name, 5).toUpperCase(), color(away.color),
        Math.max(0, Math.round(Number(b.priceCents) || 0)), Math.max(0, Math.min(slotCount({ game_type: type, config }) || 0, parseInt(b.maxPerPlayer, 10) || 0)),
        JSON.stringify(payouts), cleanText(b.notes, 1000), cleanText(b.paymentInfo, 500),
        req.user.id, act.activated, act.activation, format, type !== 'props' && b.autoDraw === true, type, JSON.stringify(config), party, home.id || null, away.id || null,
      ],
    );
    if (questions) await saveQuestions(q, rows[0].id, questions);
    await audit(q, rows[0].id, 'commissioner', 'create_pool', { name });
    return act;
  });
  if (b.partyFrom) notify(b.partyFrom);
  res.json({ slug, activated: activation.activated });
});

async function adminPool(req, res) {
  const pool = await getPool(req.params.slug);
  if (!pool || (pool.owner_id !== req.user.id && !req.user.is_owner)) {
    bad(res, 'Pool not found', 404);
    return null;
  }
  return pool;
}

// Serialize roster, terms and score edits with guest claims and automatic draws.
async function lockPool(q, id) {
  return (await q.query('SELECT * FROM pools WHERE id=$1 FOR UPDATE', [id])).rows[0];
}

function rejectEdit(message, status = 409) {
  throw Object.assign(new Error(message), { status });
}

async function freezeConfig(q, pool) {
  if (pool.game_type !== 'squares' && !pool.config_locked) {
    await q.query('UPDATE pools SET config_locked=true WHERE id=$1', [pool.id]);
  }
}

async function canResetDraw(q, pool) {
  if (!pool.drawn_at || ['live', 'final'].includes(pool.status) || ['in', 'post'].includes(pool.game_state?.state)) return false;
  const { rows } = await q.query(
    `SELECT 1 FROM scores WHERE pool_id=$1
     UNION ALL SELECT 1 FROM audit WHERE pool_id=$1 AND (action IN ('score_manual','score_auto','score_cleared')
       OR (action='status' AND detail->>'to' IN ('live','final'))) LIMIT 1`, [pool.id],
  );
  return !rows.length;
}

function editPool(change) {
  return async (req, res) => {
    const pool = await adminPool(req, res);
    if (!pool) return;
    try {
      const result = await tx(async (q) => {
        const current = await lockPool(q, pool.id);
        if (!current) rejectEdit('Board no longer available.');
        return change(q, current, req);
      });
      notify(pool.slug);
      res.json({ ok: true, ...result });
    } catch (err) {
      if (err.status) return bad(res, err.message, err.status);
      throw err;
    }
  };
}

app.post('/api/admin/pools/:slug/checkout', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  if (pool.activated) return bad(res, 'This board is already active');
  try {
    const url = await createCheckout({ user: req.user, pool, origin: `${req.protocol}://${req.get('host')}` });
    res.json({ url });
  } catch (err) {
    console.error('[checkout]', err.message);
    bad(res, `Could not start checkout: ${err.message}`, 502);
  }
});

app.post('/api/admin/pools/:slug/checkout/confirm', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  if (pool.activated) {
    if (await tx(q => autoDrawIfFull(q, pool.id))) notify(pool.slug);
    return res.json({ ok: true, alreadyActive: true });
  }
  try {
    const r = await confirmSession(req.body?.sessionId, pool.id);
    if (r.newlyActivated) await audit({ query }, pool.id, 'billing', 'activated', { via: 'checkout' });
    // A board filled before payment draws as soon as it is paid for.
    if ((await tx(q => autoDrawIfFull(q, pool.id))) || r.newlyActivated) notify(pool.slug);
    res.json({ ok: true });
  } catch (err) {
    bad(res, err.message, 402);
  }
});

app.get('/api/admin/pools/:slug', async (req, res) => {
  const pool = await adminPool(req, res);
  if (pool) res.json(await loadPoolBundle(pool, { admin: true }));
});

app.patch('/api/admin/pools/:slug', editPool(async (q, pool, req) => {
  const b = req.body || {};
  const payouts = readPayouts(b, pool.league, pool.scoring_format, pool.payouts, pool.game_type);
  if (Object.values(payouts).reduce((total, pct) => total + pct, 0) > 100) rejectEdit('Payouts add up to more than 100%', 400);
  const price = b.priceCents != null ? Math.max(0, Math.round(Number(b.priceCents) || 0)) : pool.price_cents;
  if ((pool.drawn_at || (pool.game_type === 'props' && (pool.config_locked || locked(pool)))) && (price !== pool.price_cents || Object.keys(payouts).some((p) => payouts[p] !== Number(pool.payouts[p] || 0)))) {
    rejectEdit('Price and payouts are locked after the draw.');
  }
  await q.query(
    `UPDATE pools SET name=$2, price_cents=$3, max_per_player=$4, payouts=$5::jsonb, notes=$6, payment_info=$7,
       auto_draw=$8, email_winners=$9 WHERE id=$1`,
    [
      pool.id,
      cleanText(b.name ?? pool.name, 80) || pool.name,
      price,
      b.maxPerPlayer != null ? Math.max(0, Math.min(slotCount(pool) || 0, parseInt(b.maxPerPlayer, 10) || 0)) : pool.max_per_player,
      JSON.stringify(payouts),
      b.notes != null ? cleanText(b.notes, 1000) : pool.notes,
      b.paymentInfo != null ? cleanText(b.paymentInfo, 500) : pool.payment_info,
      pool.game_type !== 'props' && (typeof b.autoDraw === 'boolean' ? b.autoDraw : pool.auto_draw),
      typeof b.emailWinners === 'boolean' ? b.emailWinners : pool.email_winners,
    ],
  );
  await audit(q, pool.id, 'commissioner', 'update_settings', null);
  // Turning auto-draw on for a board that is already full draws right away.
  await autoDrawIfFull(q, pool.id);
}));

app.delete('/api/admin/pools/:slug', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  await query('DELETE FROM pools WHERE id = $1', [pool.id]);
  notify(pool.slug);
  res.json({ ok: true });
});

app.post('/api/admin/pools/:slug/squares/bulk', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const entries = req.body?.assignments;
  if (!Array.isArray(entries) || !entries.length || entries.length > slotCount(pool)) {
    return bad(res, `Add between 1 and ${slotCount(pool)} assignments.`);
  }
  if (entries.some((entry) =>
    !Number.isInteger(entry?.idx) || entry.idx < 0 || entry.idx >= slotCount(pool)
    || typeof entry.name !== 'string' || entry.name.trim().length > 40 || !cleanText(entry.name, 40),
  )) return bad(res, 'Each assignment needs a valid square and a name of up to 40 characters.');
  const indices = entries.map((entry) => entry.idx);
  if (new Set(indices).size !== indices.length) return bad(res, 'Each square can appear only once.');
  const names = entries.map((entry) => cleanText(entry.name, 40));
  const keys = names.map(playerKey);

  try {
    await tx(async (q) => {
      const locked = await q.query('SELECT * FROM pools WHERE id = $1 FOR UPDATE', [pool.id]);
      const current = locked.rows[0];
      if (!current) throw Object.assign(new Error('Pool not found'), { status: 404 });
      if (current.drawn_at || current.status !== 'open') throw Object.assign(new Error('Bulk add is available while the board is open.'), { status: 409 });
      check(indices.every(idx => idx < slotCount(current)), 'The board size changed. Preview again.', 409);
      await freezeConfig(q, current);
      // A repeat in bulk add is an extra square for an existing player.
      const existing = await q.query('SELECT player_key, contact FROM squares WHERE pool_id=$1', [pool.id]);
      const contacts = new Map();
      const totals = new Map();
      for (const row of existing.rows) {
        const key = row.player_key;
        const values = contacts.get(key) || new Map();
        values.set(contactKey(row.contact), row.contact);
        contacts.set(key, values);
        totals.set(key, (totals.get(key) || 0) + 1);
      }
      const assignedContacts = keys.map((key, i) => {
        const total = (totals.get(key) || 0) + 1;
        if (current.max_per_player > 0 && total > current.max_per_player) {
          rejectEdit(`${names[i]} exceeds the limit of ${current.max_per_player} squares per player.`, 400);
        }
        totals.set(key, total);
        const values = contacts.get(key);
        if (values?.size > 1) rejectEdit(`Multiple contacts use ${names[i]}. Choose a distinct name.`);
        return values ? values.values().next().value : '';
      });
      const inserted = await q.query(
        `INSERT INTO squares (pool_id, idx, player_name, player_key, contact)
         SELECT $1, idx, name, key, contact FROM unnest($2::smallint[], $3::text[], $4::text[], $5::text[]) AS entry(idx, name, key, contact)
         ON CONFLICT (pool_id, idx) DO NOTHING RETURNING idx`,
        [pool.id, indices, names, keys, assignedContacts],
      );
      if (inserted.rows.length !== indices.length) {
        throw Object.assign(new Error('A square in your preview was just claimed. Review the open squares and preview again.'), { status: 409 });
      }
      await audit(q, pool.id, 'commissioner', 'assign_bulk', { squares: indices });
      await autoDrawIfFull(q, pool.id);
    });
  } catch (err) {
    if (err.status) return bad(res, err.message, err.status);
    throw err;
  }
  notify(pool.slug);
  res.json({ assigned: indices.length });
});

app.put('/api/admin/pools/:slug/squares/:idx', editPool(async (q, pool, req) => {
  if (pool.drawn_at) rejectEdit('Square ownership is locked after the draw. You can still record payments.');
  const idx = Number(req.params.idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= slotCount(pool)) rejectEdit('Bad square', 400);
  const name = cleanText(req.body?.name, 40);
  if (!name) rejectEdit('Name required', 400);
  const contact = cleanText(req.body?.contact, 80);
  const paid = !!req.body?.paid;
  const key = playerKey(name);
  const { rows } = await q.query('SELECT * FROM squares WHERE pool_id=$1 AND idx=$2', [pool.id, idx]);
  const old = rows[0];
  const others = await q.query('SELECT contact FROM squares WHERE pool_id=$1 AND player_key=$2 AND idx<>$3', [pool.id, key, idx]);
  if (others.rows.some((s) => contactKey(s.contact) !== contactKey(contact))) {
    rejectEdit('That name has another contact. Add a last initial to distinguish the players.');
  }
  await freezeConfig(q, pool);
  const same = old?.player_key === key && contactKey(old.contact) === contactKey(contact);
  await q.query(
    `INSERT INTO squares (pool_id, idx, player_name, player_key, contact, paid) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (pool_id, idx) DO UPDATE SET player_name=$3, player_key=$4, contact=$5, paid=$6,
       claim_token=$7, updates_ok=$8`,
    [pool.id, idx, name, key, contact, paid, same ? old.claim_token : null, same && old.updates_ok],
  );
  await audit(q, pool.id, 'commissioner', rows.length ? 'reassign_square' : 'assign_square', {
    square: idx, to: name, from: rows[0]?.player_name || null,
  });
  if (!rows.length) await autoDrawIfFull(q, pool.id);
}));

app.patch('/api/admin/pools/:slug/squares/:idx', editPool(async (q, pool, req) => {
  const paid = !!req.body?.paid;
  const { rows } = await q.query('UPDATE squares SET paid=$3 WHERE pool_id=$1 AND idx=$2 RETURNING player_name, contact', [pool.id, Number(req.params.idx), paid]);
  if (!rows.length) rejectEdit('Square is empty', 404);
  const { name, contact } = req.body || {};
  if (name != null && (rows[0].player_name !== name || rows[0].contact !== contact)) rejectEdit('Player changed. Refresh the board.');
  await audit(q, pool.id, 'commissioner', paid ? 'mark_paid' : 'mark_unpaid', { square: Number(req.params.idx), player: rows[0].player_name });
}));

app.delete('/api/admin/pools/:slug/squares/:idx', editPool(async (q, pool, req) => {
  if (pool.drawn_at) rejectEdit('Square ownership is locked after the draw. You can still record payments.');
  const { rows } = await q.query('DELETE FROM squares WHERE pool_id=$1 AND idx=$2 RETURNING player_name', [pool.id, Number(req.params.idx)]);
  if (rows.length) await audit(q, pool.id, 'commissioner', 'clear_square', { square: Number(req.params.idx), player: rows[0].player_name });
}));

app.post('/api/admin/pools/:slug/players/paid', editPool(async (q, pool, req) => {
  const key = String(req.body?.key || '');
  const paid = !!req.body?.paid;
  if (pool.game_type === 'props') {
    const result = await q.query('UPDATE prop_entries SET paid=$3 WHERE pool_id=$1 AND player_key=$2 RETURNING player_name', [pool.id, key, paid]);
    check(result.rows.length, 'Entry unavailable.', 404);
    await audit(q, pool.id, 'commissioner', paid ? 'entry_paid' : 'entry_unpaid', { player: result.rows[0].player_name });
    return { updated: 1 };
  }
  const candidates = await q.query('SELECT idx, contact FROM squares WHERE pool_id=$1 AND player_key=$2', [pool.id, key]);
  const groups = new Set(candidates.rows.map((s) => contactKey(s.contact)));
  if (req.body?.contact == null && groups.size > 1) rejectEdit('Choose the player by contact before marking payments.');
  const contact = contactKey(String(req.body?.contact ?? candidates.rows[0]?.contact ?? ''));
  const indices = candidates.rows.filter((s) => contactKey(s.contact) === contact).map((s) => s.idx);
  if (!indices.length) rejectEdit('Player changed. Refresh the board.');
  const { rows } = await q.query('UPDATE squares SET paid=$3 WHERE pool_id=$1 AND idx=ANY($2::smallint[]) RETURNING idx, player_name', [pool.id, indices, paid]);
  if (rows.length) {
    await audit(q, pool.id, 'commissioner', paid ? 'mark_player_paid' : 'mark_player_unpaid', {
      player: rows[0].player_name, squares: rows.map((r) => r.idx),
    });
  }
  return { updated: rows.length };
}));

app.post('/api/admin/pools/:slug/status', editPool(async (q, pool, req) => {
  const status = String(req.body?.status || '');
  if (!STATUSES.includes(status)) rejectEdit('Bad status', 400);
  if (pool.game_type === 'props') {
    check(status !== 'open' && pool.activated, 'A locked sheet cannot reopen.');
    check(status === 'locked' || locked(pool), 'Lock picks before changing the game status.');
  }
  if (status === 'open' && pool.drawn_at) rejectEdit('Numbers are drawn. Reset the draw before reopening.', 400);
  if (pool.game_type !== 'props' && (status === 'live' || status === 'final') && !pool.drawn_at) rejectEdit('Draw the numbers first', 400);
  await q.query('UPDATE pools SET status=$2 WHERE id=$1', [pool.id, status]);
  await audit(q, pool.id, 'commissioner', 'status', { from: pool.status, to: status });
}));

app.post('/api/admin/pools/:slug/draw', editPool(async (q, pool, req) => {
  if (!pool.activated) rejectEdit('Activate this board first.');
  check(pool.game_type !== 'props', 'Use Lock picks on a prop sheet.');
  if (pool.drawn_at || !(await applyDraw(q, pool.id, 'commissioner'))) rejectEdit('Numbers are already drawn', 400);
}));

app.post('/api/admin/pools/:slug/reset-draw', editPool(async (q, pool, req) => {
  if (!pool.drawn_at || req.body?.confirm !== pool.draw_seed) rejectEdit('Confirm the current draw before resetting.');
  if (!(await canResetDraw(q, pool))) rejectEdit('The draw cannot be reset once play or scoring has started.');
  await q.query(`UPDATE pools SET row_digits=NULL, col_digits=NULL, slot_map=NULL, draw_seed=NULL, drawn_at=NULL, status='locked', auto_draw=false WHERE id=$1`, [pool.id]);
  await audit(q, pool.id, 'commissioner', 'reset_draw', { previous: { slots: pool.slot_map, rows: pool.row_digits, cols: pool.col_digits, seed: pool.draw_seed } });
}));

const editScore = editPool(async (q, pool, req) => {
  const period = req.params.period;
  check(pool.game_type !== 'mvp', 'Select the award winner instead.');
  if (pool.game_type === 'props') {
    check(pool.activated && locked(pool), 'Lock the sheet before scoring.');
    await q.query("UPDATE pools SET result_at=now(), status=CASE WHEN status='open' THEN 'locked' ELSE status END WHERE id=$1", [pool.id]);
  }
  if (!scorePeriods(pool).includes(period)) rejectEdit('Bad period', 400);
  const previous = (await q.query('SELECT home, away, source FROM scores WHERE pool_id=$1 AND period=$2', [pool.id, period])).rows[0];
  const expected = req.body?.previous;
  if (previous?.home !== expected?.home || previous?.away !== expected?.away || previous?.source !== expected?.source) {
    rejectEdit('Confirm the current score before correcting it.');
  }
  if (req.method === 'DELETE') {
    if (!previous) rejectEdit('No score to clear.');
    await q.query('DELETE FROM scores WHERE pool_id=$1 AND period=$2', [pool.id, period]);
    await audit(q, pool.id, 'commissioner', 'score_cleared', { period, previous });
    return;
  }
  const { home, away } = req.body || {};
  if (![home, away].every((v) => /^\d{1,3}$/.test(String(v)))) rejectEdit('Enter both scores', 400);
  await q.query(
    `INSERT INTO scores (pool_id, period, home, away, source) VALUES ($1,$2,$3,$4,'manual')
     ON CONFLICT (pool_id, period) DO UPDATE SET home=$3, away=$4, source='manual', updated_at=now()`,
    [pool.id, period, Number(home), Number(away)],
  );
  await audit(q, pool.id, 'commissioner', 'score_manual', { period, home: Number(home), away: Number(away), previous });
});
app.put('/api/admin/pools/:slug/scores/:period', editScore);
app.delete('/api/admin/pools/:slug/scores/:period', editScore);

app.post('/api/admin/pools/:slug/announcements', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  if (!rateLimit(req, 'announce', 20, 60 * 60 * 1000)) return bad(res, 'Too many announcements. Try again in a bit.', 429);
  const body = cleanMessage(req.body?.body, ANNOUNCE_MAX);
  if (!body) return bad(res, 'Write a message first');
  const wantsEmail = req.body?.email === true;
  if (wantsEmail && !emailEnabled()) return bad(res, 'Email is not set up on this server yet. Post without email.', 503);
  if (wantsEmail && (await emailedAnnouncementsToday(pool.id)) >= ANNOUNCE_EMAILS_PER_DAY) {
    return bad(res, `You can email up to ${ANNOUNCE_EMAILS_PER_DAY} announcements a day on one board. Post this one without email, or send it tomorrow.`, 429);
  }
  const author = cleanText(req.user.name, 60);
  const created = await tx(async (q) => {
    await q.query('UPDATE announcements SET cleared_at = now() WHERE pool_id = $1 AND cleared_at IS NULL', [pool.id]);
    const { rows } = await q.query(
      'INSERT INTO announcements (pool_id, body, author, email_pending) VALUES ($1,$2,$3,$4) RETURNING id',
      [pool.id, body, author, wantsEmail],
    );
    await audit(q, pool.id, 'commissioner', 'announcement', { email: wantsEmail, chars: body.length });
    return rows[0];
  });
  notify(pool.slug);
  res.json({ ok: true, id: created.id });
  if (wantsEmail) {
    sendAnnouncementEmails({ announcementId: created.id, audit, notify })
      .catch((err) => console.warn(`[announce] ${pool.slug}: ${err.message}`));
  }
});

app.delete('/api/admin/pools/:slug/announcements', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const { rows } = await query('UPDATE announcements SET cleared_at = now() WHERE pool_id = $1 AND cleared_at IS NULL RETURNING id', [pool.id]);
  if (rows.length) await audit({ query }, pool.id, 'commissioner', 'announcement_cleared', null);
  notify(pool.slug);
  res.json({ ok: true });
});

app.post('/api/admin/pools/:slug/sync', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  if (!pool.espn_event_id) return bad(res, 'This pool is not linked to a live game');
  try {
    await syncPool(pool, true);
    res.json({ ok: true });
  } catch (err) {
    bad(res, `Live score sync failed: ${err.message}`, 502);
  }
});

app.use('/api', (_req, res) => bad(res, 'Not found', 404));

// ---------- Live score poller ----------
async function syncPool(pool, force = false, event = null) {
  const ev = event || (await fetchEvent(pool.league, pool.espn_event_id));
  await tx(async (q) => {
    const current = await lockPool(q, pool.id);
    if (current) await saveGame(q, current, ev);
  });
  notify(pool.slug);
  return force;
}

async function saveGame(q, pool, ev) {
  const periods = scorePeriods(pool);
  const pending = ev.pending.filter((period) => periods.includes(period));
  await q.query('UPDATE pools SET game_state=$2::jsonb WHERE id=$1', [
    pool.id,
    JSON.stringify({ state: ev.state, detail: ev.detail, period: ev.period, pending, home: ev.home.score, away: ev.away.score, updatedAt: new Date().toISOString() }),
  ]);
  const props = pool.game_type === 'props';
  if (pool.drawn_at || (props && (locked(pool) || ['in', 'post'].includes(ev.state)))) {
    let changed = false;
    const existing = await q.query('SELECT period, source, home, away FROM scores WHERE pool_id=$1', [pool.id]);
    const byPeriod = new Map(existing.rows.map((r) => [r.period, r]));
    for (const period of periods) {
      const s = period === 'q4' && ev.regulation ? ev.regulation : ev.scores[period];
      if (!s) continue;
      const cur = byPeriod.get(period);
      if (cur && (cur.source === 'manual' || (cur.home === s.home && cur.away === s.away))) continue;
      const updated = await q.query(
        `INSERT INTO scores (pool_id, period, home, away, source) VALUES ($1,$2,$3,$4,'live')
         ON CONFLICT (pool_id, period) DO UPDATE SET home=$3, away=$4, source='live', updated_at=now()
         WHERE scores.source <> 'manual' RETURNING period`,
        [pool.id, period, s.home, s.away],
      );
      if (updated.rows.length) {
        changed = true;
        await audit(q, pool.id, 'live scores', 'score_auto', { period, home: s.home, away: s.away });
      }
    }
    if (changed && props) await q.query('UPDATE pools SET result_at=now() WHERE id=$1', [pool.id]);
    let next = props && pool.status === 'open' ? 'locked' : pool.status;
    if (ev.state === 'in' && next === 'locked') next = 'live';
    if (ev.state === 'post' && ev.scores.final) next = 'final';
    if (next !== pool.status) {
      await q.query('UPDATE pools SET status=$2 WHERE id=$1', [pool.id, next]);
      await audit(q, pool.id, 'live scores', 'status', { from: pool.status, to: next });
    }
  }
}

let polling = false;
// Auto-draw boards also draw at kickoff when at least one spot is claimed, so a board
// nobody is watching still plays. Open spots stay unclaimed. Boards more than 12 hours
// past kickoff are left alone, so old undrawn boards never draw by surprise.
async function drawAtKickoff() {
  const { rows } = await query(`SELECT p.id, p.slug FROM pools p
    WHERE p.auto_draw AND p.activated AND p.drawn_at IS NULL AND p.status = 'open' AND p.game_type <> 'props'
      AND (p.game_time <= now() OR p.game_state->>'state' IN ('in', 'post'))
      AND (p.game_time IS NULL OR p.game_time > now() - interval '12 hours')
      AND EXISTS (SELECT 1 FROM squares s WHERE s.pool_id = p.id)`);
  for (const { id, slug } of rows) {
    try {
      if (await tx((q) => applyDraw(q, id, 'auto draw at kickoff'))) notify(slug);
    } catch (err) {
      console.warn('[draw] kickoff', slug, err.message);
    }
  }
}

async function pollLive() {
  if (polling || !hasScoresKey()) return;
  polling = true;
  try {
    const { rows } = await query(
      `SELECT * FROM pools p WHERE espn_event_id IS NOT NULL AND activated
         AND (status <> 'final' OR (
           (drawn_at IS NOT NULL OR game_type='props') AND COALESCE(game_time, drawn_at) > now() - interval '12 hours'
           AND (
             ((scoring_format = 'overtime' OR game_type='props') AND NOT EXISTS (SELECT 1 FROM scores s WHERE s.pool_id = p.id AND s.period = 'q4'))
             OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(game_state->'pending') AS missing(period)
                        WHERE NOT EXISTS (SELECT 1 FROM scores s WHERE s.pool_id=p.id AND s.period=missing.period))
           )
         ))
         AND (game_time IS NULL OR game_time < now() + interval '30 minutes')
         AND (game_time IS NULL OR game_time > now() - interval '12 hours')`,
    );
    // One score lookup per game, shared by every active board on that game.
    const byGame = new Map();
    for (const pool of rows) {
      const k = `${pool.league}:${pool.espn_event_id}`;
      byGame.set(k, [...(byGame.get(k) || []), pool]);
    }
    for (const pools of byGame.values()) {
      let ev;
      try {
        ev = await fetchEvent(pools[0].league, pools[0].espn_event_id);
      } catch (err) {
        console.warn(`[poll] ${pools[0].league} game ${pools[0].espn_event_id}: ${err.message}`);
        continue;
      }
      for (const pool of pools) {
        await syncPool(pool, false, ev).catch((err) => console.warn(`[poll] ${pool.slug}: ${err.message}`));
      }
    }
  } catch (err) {
    console.warn('[poll]', err.message);
  } finally {
    polling = false;
  }
}

// ---------- Static frontend ----------
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  const shell = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const TEMPLATE_PAGES = [
    '/point-differential-football-pool.html',
    '/super-bowl-mvp-pool.html',
    '/super-bowl-prop-sheet.html',
    '/football-squares-printable.html',
    '/50-square-football-pool.html',
    '/25-square-football-pool.html',
    '/football-squares-with-numbers.html',
    '/basketball-squares-printable.html',
    '/how-to-play-football-squares.html',
  ];
  app.get(['/', '/index.html', ...TEMPLATE_PAGES, '/signup', '/demo', '/demo/:type'], captureSignupSource);
  // Logged-out visitors get the homepage already rendered into the HTML (see web/ssr-landing.jsx).
  let landingHtml = shell;
  const ssrEntry = path.resolve('dist-ssr', 'ssr-landing.js');
  if (fs.existsSync(ssrEntry)) {
    import(pathToFileURL(ssrEntry).href)
      .then(({ renderLanding }) => {
        const body = renderLanding({ billing: { enabled: billing.enabled, priceCents: billing.priceCents, freeBoards: billing.freeBoards }, user: null });
        landingHtml = shell.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
      })
      .catch((err) => console.warn('[ssr] landing render failed, serving the plain shell:', err.message));
  }
  app.get(['/', '/index.html'], (req, res) => {
    res.links({ canonical: 'https://www.gotsquares.com/' }).type('html').send(req.user ? shell : landingHtml);
  });
  installGuides(app);
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const setAttr = (html, re, value) => html.replace(re, (_m, prefix) => prefix + esc(value));
  const withMeta = (title, desc, url, image) => {
    let html = shell.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`);
    html = setAttr(html, /(property="og:title" content=")[^"]*/, title);
    html = setAttr(html, /(name="twitter:title" content=")[^"]*/, title);
    html = setAttr(html, /(name="description" content=")[^"]*/, desc);
    html = setAttr(html, /(property="og:description" content=")[^"]*/, desc);
    html = setAttr(html, /(name="twitter:description" content=")[^"]*/, desc);
    if (image) {
      html = setAttr(html, /(property="og:image" content=")[^"]*/, image.url);
      html = setAttr(html, /(name="twitter:image" content=")[^"]*/, image.url);
      html = setAttr(html, /(property="og:image:alt" content=")[^"]*/, image.alt);
      html = setAttr(html, /(name="twitter:image:alt" content=")[^"]*/, image.alt);
    }
    return setAttr(html, /(property="og:url" content=")[^"]*/, url);
  };
  const BOARD_IMAGE = { url: 'https://www.gotsquares.com/og-board.png', alt: 'Grab a square on this GotSquares board. No app needed.' };
  app.get('/demo', (_req, res) => {
    res.set('X-Robots-Tag', 'noindex').type('html').send(withMeta(
      'Try a demo board | GotSquares',
      'Try a guest claim, the TV display, and the commissioner tools using sample data.',
      'https://www.gotsquares.com/demo',
    ));
  });
  // Shared board links get a preview with the pool's own name and price.
  app.get(['/p/:slug', '/p/:slug/tv'], async (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    try {
      const pool = await getPool(req.params.slug);
      if (pool) {
        const { rows } = await query('SELECT COUNT(*)::int AS n FROM squares WHERE pool_id = $1', [pool.id]);
        const left = slotCount(pool) - rows[0].n;
        if (pool.game_type !== 'squares') {
          const desc = pool.game_type === 'props' ? (locked(pool) ? 'Follow the leaderboard.' : 'Make your picks before kickoff.')
            : pool.drawn_at ? 'Follow the winners.' : left ? left + ' slots left.' : 'Waiting for the draw.';
          return res.type('html').send(withMeta(pool.name + ' | ' + TYPES[pool.game_type], desc, 'https://www.gotsquares.com/p/' + pool.slug));
        }
        const price = pool.price_cents ? `$${(pool.price_cents / 100).toFixed(pool.price_cents % 100 ? 2 : 0)} a square` : 'Free to play';
        const matchup = `${pool.away_team} at ${pool.home_team}.`;
        const open = pool.status === 'open' && pool.activated !== false;
        let title = `Grab a square: ${pool.name}`;
        let desc = `${matchup} ${price}. ${left} squares left. Tap to grab yours, no app needed.`;
        if (pool.status === 'final') {
          title = `Final: ${pool.name}`;
          desc = `${matchup} The game is over. See who won each quarter.`;
        } else if (pool.status === 'live') {
          title = `Live now: ${pool.name}`;
          desc = `${matchup} Follow the board as live scores fill in the winners.`;
        } else if (!open || left <= 0) {
          title = `${pool.name} | GotSquares`;
          if (pool.status === 'locked') desc = `${matchup} The board is locked. Check your squares and follow the numbers live.`;
          else if (left <= 0) desc = `${matchup} The board is full. Check your squares and follow the game live.`;
          else desc = `${matchup} ${price}. The board opens soon.`;
        }
        return res.type('html').send(withMeta(title, desc, `https://www.gotsquares.com/p/${pool.slug}`, BOARD_IMAGE));
      }
    } catch (err) {
      console.warn('[meta]', err.message);
    }
    res.type('html').send(shell);
  });
  app.get('/{*splat}', (_req, res) => res.set('X-Robots-Tag', 'noindex').type('html').send(shell));
}

app.use((err, _req, res, _next) => {
  if (err.status >= 400 && err.status < 500) return bad(res, err.message, err.status);
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

const port = Number(process.env.PORT || 3000);
initDb().then((kind) => {
  app.listen(port, () => console.log(`[squares] listening on :${port} (${kind})`));
  setInterval(pollLive, Number(process.env.POLL_MS || 30000));
  setInterval(() => drawAtKickoff().catch((err) => console.warn('[draw] kickoff:', err.message)), Number(process.env.KICKOFF_DRAW_MS || 30000));
  pollLive();
  setInterval(() => runEmailJobs({ audit, notify }), Number(process.env.EMAIL_JOB_MS || 60000));
});
