import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import QRCode from 'qrcode';
import { initDb, query, tx } from './db.js';
import { requireAdmin, isAdmin, checkPassword, setSession, clearSession } from './auth.js';
import { LEAGUES, listGames, fetchEvent, hasScoresKey } from './scores.js';
import { PERIODS, newDraw, computeResults, slugify, playerKey, hashToken } from './logic.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));

const bus = new EventEmitter();
bus.setMaxListeners(0);
const notify = (slug) => bus.emit('change', slug);

const STATUSES = ['open', 'locked', 'live', 'final'];
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const cleanText = (v, max = 60) => String(v ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, max);

async function audit(q, poolId, actor, action, detail = null) {
  await q.query('INSERT INTO audit (pool_id, actor, action, detail) VALUES ($1,$2,$3,$4::jsonb)', [
    poolId, actor, action, detail ? JSON.stringify(detail) : null,
  ]);
}

async function getPool(slug) {
  const { rows } = await query('SELECT * FROM pools WHERE slug = $1', [slug]);
  return rows[0] || null;
}

async function loadPoolBundle(pool, { admin = false } = {}) {
  const [sq, sc] = await Promise.all([
    query('SELECT * FROM squares WHERE pool_id = $1 ORDER BY idx', [pool.id]),
    query('SELECT * FROM scores WHERE pool_id = $1', [pool.id]),
  ]);
  const squares = sq.rows;
  const summary = computeResults(pool, squares, sc.rows);
  const out = {
    pool: {
      slug: pool.slug,
      name: pool.name,
      league: pool.league,
      espnEventId: pool.espn_event_id,
      gameTime: pool.game_time,
      home: { name: pool.home_team, abbr: pool.home_abbr, color: pool.home_color },
      away: { name: pool.away_team, abbr: pool.away_abbr, color: pool.away_color },
      priceCents: pool.price_cents,
      maxPerPlayer: pool.max_per_player,
      payouts: pool.payouts,
      status: pool.status,
      rowDigits: pool.row_digits,
      colDigits: pool.col_digits,
      drawnAt: pool.drawn_at,
      drawSeed: pool.drawn_at ? pool.draw_seed : null,
      notes: pool.notes,
      paymentInfo: pool.payment_info,
      game: pool.game_state,
      createdAt: pool.created_at,
    },
    squares: squares.map((s) =>
      admin
        ? { idx: s.idx, name: s.player_name, key: s.player_key, contact: s.contact, paid: s.paid, claimedAt: s.claimed_at }
        : { idx: s.idx, name: s.player_name },
    ),
    summary,
  };
  if (admin) {
    const { rows } = await query('SELECT at, actor, action, detail FROM audit WHERE pool_id = $1 ORDER BY at DESC, id DESC LIMIT 300', [pool.id]);
    out.audit = rows;
    const players = new Map();
    for (const s of squares) {
      const p = players.get(s.player_key) || { key: s.player_key, name: s.player_name, contact: s.contact, squares: 0, paid: 0 };
      p.squares += 1;
      if (s.paid) p.paid += 1;
      if (!p.contact && s.contact) p.contact = s.contact;
      players.set(s.player_key, p);
    }
    out.players = [...players.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  return out;
}

// ---------- Public API ----------
app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/config', (req, res) => {
  res.json({ leagues: Object.entries(LEAGUES).map(([id, l]) => ({ id, label: l.label })), liveScores: hasScoresKey(), admin: isAdmin(req) });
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

app.get('/api/pools/:slug/qr.svg', async (req, res) => {
  const pool = await getPool(req.params.slug);
  if (!pool) return bad(res, 'Pool not found', 404);
  const url = `${req.protocol}://${req.get('host')}/p/${pool.slug}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, color: { dark: '#0b1220', light: '#ffffff' } });
  res.type('image/svg+xml').send(svg);
});

app.post('/api/pools/:slug/claim', async (req, res) => {
  const name = cleanText(req.body?.name, 40);
  const contact = cleanText(req.body?.contact, 80);
  const indices = [...new Set((req.body?.indices || []).map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n < 100);
  if (!name) return bad(res, 'Enter your name');
  if (!indices.length) return bad(res, 'Pick at least one square');
  const key = playerKey(name);
  try {
    const claims = await tx(async (q) => {
      const { rows } = await q.query('SELECT * FROM pools WHERE slug = $1 FOR UPDATE', [req.params.slug]);
      const pool = rows[0];
      if (!pool) throw Object.assign(new Error('Pool not found'), { status: 404 });
      if (pool.status !== 'open') throw new Error('This board is locked. Ask the commissioner for help.');
      const taken = await q.query('SELECT idx FROM squares WHERE pool_id = $1 AND idx = ANY($2::smallint[])', [pool.id, indices]);
      if (taken.rows.length) {
        const list = taken.rows.map((r) => r.idx).join(', ');
        throw Object.assign(new Error(`Someone just grabbed square${taken.rows.length > 1 ? 's' : ''} ${list}. Pick again.`), { status: 409 });
      }
      if (pool.max_per_player > 0) {
        const mine = await q.query('SELECT COUNT(*)::int AS n FROM squares WHERE pool_id = $1 AND player_key = $2', [pool.id, key]);
        const have = mine.rows[0].n;
        if (have + indices.length > pool.max_per_player) {
          throw new Error(`Limit is ${pool.max_per_player} squares per player. You have ${have}.`);
        }
      }
      const out = [];
      for (const idx of indices) {
        const token = crypto.randomBytes(16).toString('base64url');
        await q.query(
          'INSERT INTO squares (pool_id, idx, player_name, player_key, contact, claim_token) VALUES ($1,$2,$3,$4,$5,$6)',
          [pool.id, idx, name, key, contact, hashToken(token)],
        );
        out.push({ idx, token });
      }
      await audit(q, pool.id, name, 'claim', { squares: indices });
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
  if (pool.status !== 'open') return bad(res, 'Board is locked');
  const { rows } = await query(
    'DELETE FROM squares WHERE pool_id = $1 AND idx = $2 AND claim_token = $3 AND paid = false RETURNING player_name',
    [pool.id, idx, hashToken(token)],
  );
  if (!rows.length) return bad(res, 'Could not release that square (it may already be marked paid).', 403);
  await audit({ query }, pool.id, rows[0].player_name, 'release', { square: idx });
  notify(pool.slug);
  res.json({ ok: true });
});

// ---------- Admin API ----------
app.post('/api/admin/login', (req, res) => {
  const r = checkPassword(req, req.body?.password);
  if (!r.ok) return bad(res, r.error, 401);
  setSession(req, res);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

app.use('/api/admin', requireAdmin);

app.get('/api/admin/games', async (req, res) => {
  const league = String(req.query.league || 'nfl');
  const dates = req.query.dates ? String(req.query.dates).replace(/[^0-9-]/g, '') : undefined;
  try {
    res.json({ games: await listGames(league, dates) });
  } catch (err) {
    bad(res, `Could not load schedule: ${err.message}`, 502);
  }
});

app.get('/api/admin/pools', async (_req, res) => {
  const { rows } = await query(`
    SELECT p.*,
      (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id) AS claimed,
      (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id AND s.paid) AS paid
    FROM pools p ORDER BY COALESCE(p.game_time, p.created_at) DESC`);
  res.json({
    pools: rows.map((p) => ({
      slug: p.slug,
      name: p.name,
      league: p.league,
      status: p.status,
      gameTime: p.game_time,
      home: { name: p.home_team, abbr: p.home_abbr, color: p.home_color },
      away: { name: p.away_team, abbr: p.away_abbr, color: p.away_color },
      priceCents: p.price_cents,
      claimed: p.claimed,
      paid: p.paid,
      game: p.game_state,
    })),
  });
});

function readPayouts(body, fallback) {
  const src = body?.payouts || fallback || { q1: 20, q2: 20, q3: 20, final: 40 };
  const out = {};
  for (const p of PERIODS) out[p] = Math.max(0, Math.min(100, Number(src[p]) || 0));
  return out;
}

app.post('/api/admin/pools', async (req, res) => {
  const b = req.body || {};
  const name = cleanText(b.name, 80);
  if (!name) return bad(res, 'Give the pool a name');
  const league = LEAGUES[b.league] ? b.league : 'nfl';
  const home = b.home || {};
  const away = b.away || {};
  if (!cleanText(home.name) || !cleanText(away.name)) return bad(res, 'Both teams are required');
  const payouts = readPayouts(b);
  const total = PERIODS.reduce((a, p) => a + payouts[p], 0);
  if (total > 100) return bad(res, 'Payouts add up to more than 100%');
  const slug = slugify(name);
  const color = (c) => (/^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : null);
  const { rows } = await query(
    `INSERT INTO pools (slug, name, league, espn_event_id, game_time, home_team, home_abbr, home_color,
       away_team, away_abbr, away_color, price_cents, max_per_player, payouts, notes, payment_info)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16) RETURNING *`,
    [
      slug, name, league, b.espnEventId ? String(b.espnEventId).slice(0, 20) : null,
      b.gameTime ? new Date(b.gameTime).toISOString() : null,
      cleanText(home.name), cleanText(home.abbr || home.name, 5).toUpperCase(), color(home.color),
      cleanText(away.name), cleanText(away.abbr || away.name, 5).toUpperCase(), color(away.color),
      Math.max(0, Math.round(Number(b.priceCents) || 0)), Math.max(0, Math.min(100, parseInt(b.maxPerPlayer, 10) || 0)),
      JSON.stringify(payouts), cleanText(b.notes, 1000), cleanText(b.paymentInfo, 500),
    ],
  );
  await audit({ query }, rows[0].id, 'commissioner', 'create_pool', { name });
  res.json({ slug });
});

async function adminPool(req, res) {
  const pool = await getPool(req.params.slug);
  if (!pool) bad(res, 'Pool not found', 404);
  return pool;
}

app.get('/api/admin/pools/:slug', async (req, res) => {
  const pool = await adminPool(req, res);
  if (pool) res.json(await loadPoolBundle(pool, { admin: true }));
});

app.patch('/api/admin/pools/:slug', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const b = req.body || {};
  const payouts = readPayouts(b, pool.payouts);
  if (PERIODS.reduce((a, p) => a + payouts[p], 0) > 100) return bad(res, 'Payouts add up to more than 100%');
  await query(
    `UPDATE pools SET name=$2, price_cents=$3, max_per_player=$4, payouts=$5::jsonb, notes=$6, payment_info=$7 WHERE id=$1`,
    [
      pool.id,
      cleanText(b.name ?? pool.name, 80) || pool.name,
      b.priceCents != null ? Math.max(0, Math.round(Number(b.priceCents) || 0)) : pool.price_cents,
      b.maxPerPlayer != null ? Math.max(0, Math.min(100, parseInt(b.maxPerPlayer, 10) || 0)) : pool.max_per_player,
      JSON.stringify(payouts),
      b.notes != null ? cleanText(b.notes, 1000) : pool.notes,
      b.paymentInfo != null ? cleanText(b.paymentInfo, 500) : pool.payment_info,
    ],
  );
  await audit({ query }, pool.id, 'commissioner', 'update_settings', null);
  notify(pool.slug);
  res.json({ ok: true });
});

app.delete('/api/admin/pools/:slug', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  await query('DELETE FROM pools WHERE id = $1', [pool.id]);
  notify(pool.slug);
  res.json({ ok: true });
});

app.put('/api/admin/pools/:slug/squares/:idx', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const idx = Number(req.params.idx);
  if (!Number.isInteger(idx) || idx < 0 || idx > 99) return bad(res, 'Bad square');
  const name = cleanText(req.body?.name, 40);
  if (!name) return bad(res, 'Name required');
  const contact = cleanText(req.body?.contact, 80);
  const paid = !!req.body?.paid;
  const { rows } = await query('SELECT player_name FROM squares WHERE pool_id=$1 AND idx=$2', [pool.id, idx]);
  await query(
    `INSERT INTO squares (pool_id, idx, player_name, player_key, contact, paid) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (pool_id, idx) DO UPDATE SET player_name=$3, player_key=$4, contact=$5, paid=$6, claim_token=NULL`,
    [pool.id, idx, name, playerKey(name), contact, paid],
  );
  await audit({ query }, pool.id, 'commissioner', rows.length ? 'reassign_square' : 'assign_square', {
    square: idx, to: name, from: rows[0]?.player_name || null,
  });
  notify(pool.slug);
  res.json({ ok: true });
});

app.patch('/api/admin/pools/:slug/squares/:idx', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const paid = !!req.body?.paid;
  const { rows } = await query('UPDATE squares SET paid=$3 WHERE pool_id=$1 AND idx=$2 RETURNING player_name', [pool.id, Number(req.params.idx), paid]);
  if (!rows.length) return bad(res, 'Square is empty', 404);
  await audit({ query }, pool.id, 'commissioner', paid ? 'mark_paid' : 'mark_unpaid', { square: Number(req.params.idx), player: rows[0].player_name });
  notify(pool.slug);
  res.json({ ok: true });
});

app.delete('/api/admin/pools/:slug/squares/:idx', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const { rows } = await query('DELETE FROM squares WHERE pool_id=$1 AND idx=$2 RETURNING player_name', [pool.id, Number(req.params.idx)]);
  if (rows.length) await audit({ query }, pool.id, 'commissioner', 'clear_square', { square: Number(req.params.idx), player: rows[0].player_name });
  notify(pool.slug);
  res.json({ ok: true });
});

app.post('/api/admin/pools/:slug/players/paid', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const key = String(req.body?.key || '');
  const paid = !!req.body?.paid;
  const { rows } = await query('UPDATE squares SET paid=$3 WHERE pool_id=$1 AND player_key=$2 RETURNING idx, player_name', [pool.id, key, paid]);
  if (rows.length) {
    await audit({ query }, pool.id, 'commissioner', paid ? 'mark_player_paid' : 'mark_player_unpaid', {
      player: rows[0].player_name, squares: rows.map((r) => r.idx),
    });
  }
  notify(pool.slug);
  res.json({ ok: true, updated: rows.length });
});

app.post('/api/admin/pools/:slug/status', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const status = String(req.body?.status || '');
  if (!STATUSES.includes(status)) return bad(res, 'Bad status');
  if (status === 'open' && pool.drawn_at) return bad(res, 'Numbers are drawn. Reset the draw before reopening.');
  if ((status === 'live' || status === 'final') && !pool.drawn_at) return bad(res, 'Draw the numbers first');
  await query('UPDATE pools SET status=$2 WHERE id=$1', [pool.id, status]);
  await audit({ query }, pool.id, 'commissioner', 'status', { from: pool.status, to: status });
  notify(pool.slug);
  res.json({ ok: true });
});

app.post('/api/admin/pools/:slug/draw', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  if (pool.drawn_at) return bad(res, 'Numbers are already drawn');
  const d = newDraw();
  await query(
    `UPDATE pools SET row_digits=$2::jsonb, col_digits=$3::jsonb, draw_seed=$4, drawn_at=now(),
       status = CASE WHEN status='open' THEN 'locked' ELSE status END WHERE id=$1`,
    [pool.id, JSON.stringify(d.rows), JSON.stringify(d.cols), d.seed],
  );
  await audit({ query }, pool.id, 'commissioner', 'draw_numbers', { rows: d.rows, cols: d.cols, seed: d.seed });
  notify(pool.slug);
  res.json({ ok: true });
});

app.post('/api/admin/pools/:slug/reset-draw', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const sc = await query('SELECT COUNT(*)::int AS n FROM scores WHERE pool_id=$1', [pool.id]);
  if (sc.rows[0].n > 0) return bad(res, 'Scores are already recorded. Clear them before resetting the draw.');
  await query(`UPDATE pools SET row_digits=NULL, col_digits=NULL, draw_seed=NULL, drawn_at=NULL, status='locked' WHERE id=$1`, [pool.id]);
  await audit({ query }, pool.id, 'commissioner', 'reset_draw', { previous: { rows: pool.row_digits, cols: pool.col_digits, seed: pool.draw_seed } });
  notify(pool.slug);
  res.json({ ok: true });
});

app.put('/api/admin/pools/:slug/scores/:period', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  const period = req.params.period;
  if (!PERIODS.includes(period)) return bad(res, 'Bad period');
  const home = parseInt(req.body?.home, 10);
  const away = parseInt(req.body?.away, 10);
  if (!(home >= 0 && away >= 0 && home < 1000 && away < 1000)) return bad(res, 'Enter both scores');
  await query(
    `INSERT INTO scores (pool_id, period, home, away, source) VALUES ($1,$2,$3,$4,'manual')
     ON CONFLICT (pool_id, period) DO UPDATE SET home=$3, away=$4, source='manual', updated_at=now()`,
    [pool.id, period, home, away],
  );
  await audit({ query }, pool.id, 'commissioner', 'score_manual', { period, home, away });
  notify(pool.slug);
  res.json({ ok: true });
});

app.delete('/api/admin/pools/:slug/scores/:period', async (req, res) => {
  const pool = await adminPool(req, res);
  if (!pool) return;
  await query('DELETE FROM scores WHERE pool_id=$1 AND period=$2', [pool.id, req.params.period]);
  await audit({ query }, pool.id, 'commissioner', 'score_cleared', { period: req.params.period });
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
async function syncPool(pool, force = false) {
  const ev = await fetchEvent(pool.league, pool.espn_event_id);
  await query('UPDATE pools SET game_state=$2::jsonb WHERE id=$1', [
    pool.id,
    JSON.stringify({ state: ev.state, detail: ev.detail, period: ev.period, clock: ev.clock, home: ev.home.score, away: ev.away.score, updatedAt: new Date().toISOString() }),
  ]);
  if (pool.drawn_at) {
    const existing = await query('SELECT period, source, home, away FROM scores WHERE pool_id=$1', [pool.id]);
    const byPeriod = new Map(existing.rows.map((r) => [r.period, r]));
    for (const [period, s] of Object.entries(ev.scores)) {
      const cur = byPeriod.get(period);
      if (cur && (cur.source === 'manual' || (cur.home === s.home && cur.away === s.away))) continue;
      await query(
        `INSERT INTO scores (pool_id, period, home, away, source) VALUES ($1,$2,$3,$4,'live')
         ON CONFLICT (pool_id, period) DO UPDATE SET home=$3, away=$4, source='live', updated_at=now()`,
        [pool.id, period, s.home, s.away],
      );
      await audit({ query }, pool.id, 'live scores', 'score_auto', { period, home: s.home, away: s.away });
    }
    let next = pool.status;
    if (ev.state === 'in' && pool.status === 'locked') next = 'live';
    if (ev.state === 'post' && ev.scores.final) next = 'final';
    if (next !== pool.status) {
      await query('UPDATE pools SET status=$2 WHERE id=$1', [pool.id, next]);
      await audit({ query }, pool.id, 'live scores', 'status', { from: pool.status, to: next });
    }
  }
  notify(pool.slug);
  return force;
}

let polling = false;
async function pollLive() {
  if (polling || !hasScoresKey()) return;
  polling = true;
  try {
    const { rows } = await query(
      `SELECT * FROM pools WHERE espn_event_id IS NOT NULL AND status <> 'final'
         AND (game_time IS NULL OR game_time < now() + interval '30 minutes')
         AND (game_time IS NULL OR game_time > now() - interval '12 hours')`,
    );
    for (const pool of rows) {
      await syncPool(pool).catch((err) => console.warn(`[poll] ${pool.slug}: ${err.message}`));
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
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

const port = Number(process.env.PORT || 3000);
initDb().then((kind) => {
  app.listen(port, () => console.log(`[squares] listening on :${port} (${kind})`));
  setInterval(pollLive, Number(process.env.POLL_MS || 30000));
  pollLive();
});
