// Email alerts sent by a background job (needs RESEND_API_KEY):
//  - winner emails: when a period's score settles, the winning square's player gets an email,
//    if they left an email address when they claimed.
//  - board reminders: a few hours before kickoff, the commissioner hears about a board that
//    still has open squares.
// Every email is recorded in email_log first, so each one goes out once even across restarts.
// A reservation still marked 'sending' after EMAIL_STALE_MS was cut off (the app restarted mid-send),
// so it is tried again with the same Resend idempotency key, which stops a second copy if the first got out.
import { query } from './db.js';
import { emailEnabled, sendEmail } from './email.js';
import { resultsFor } from './games/index.js';
import { entriesFor, questionsFor } from './games/props.js';
import { slotCount } from '../shared/games.js';
import { signValue } from './auth.js';

const SITE_URL = (process.env.SITE_URL || 'https://www.gotsquares.com').replace(/\/$/, '');
// Wait for a score to sit unchanged this long before emailing, so quick corrections don't email the wrong person.
const SETTLE_MS = Math.max(0, Number(process.env.WINNER_EMAIL_DELAY_MS ?? 120000));
// Ignore scores older than this, so old boards don't send emails when the job first starts.
const WINNER_WINDOW_HOURS = 6;
// How long before kickoff the commissioner gets the open-squares reminder.
const REMINDER_LEAD_MS = Math.max(0, Number(process.env.REMINDER_LEAD_MS ?? 3 * 3600 * 1000));
// Boards made right before kickoff don't need a reminder minutes later.
const REMINDER_MIN_AGE_MS = Math.max(0, Number(process.env.REMINDER_MIN_AGE_MS ?? 3600 * 1000));
const MAX_ATTEMPTS = 3;
// A send never takes this long, so a 'sending' entry older than this was abandoned.
const STALE_MS = Math.max(0, Number(process.env.EMAIL_STALE_MS ?? 10 * 60 * 1000));
// Resend keeps idempotency keys for 24 hours; past that a retry could send a second copy, so it is left alone.
const RECLAIM_WINDOW_HOURS = 23;

export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (cents) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

// Reserve a send. Returns the Resend idempotency key if this caller should send it now, or null.
// It sends a new entry, a failed one with tries left (as a new attempt with a new key), or one
// abandoned mid-send by a restart (the same attempt again, with the same key).
export async function claimSend(poolId, kind, ref, recipient) {
  const { rows } = await query(
    `INSERT INTO email_log (pool_id, kind, ref, recipient, claimed_at) VALUES ($1,$2,$3,$4, now())
     ON CONFLICT (pool_id, kind, ref) DO UPDATE SET status='sending', recipient=$4, claimed_at=now(),
       attempts = CASE WHEN email_log.status='failed' THEN email_log.attempts+1 ELSE email_log.attempts END
       WHERE (email_log.status='failed' AND email_log.attempts < ${MAX_ATTEMPTS})
          OR (email_log.status='sending'
              AND email_log.claimed_at <= now() - $5::bigint * interval '1 millisecond'
              AND email_log.claimed_at > now() - interval '${RECLAIM_WINDOW_HOURS} hours')
     RETURNING attempts`,
    [poolId, kind, ref, recipient, STALE_MS],
  );
  return rows.length ? `gotsquares-${poolId}-${kind}-${ref}-${rows[0].attempts}` : null;
}

export async function deliver(poolId, kind, ref, key, message) {
  const mark = (status) => query(
    `UPDATE email_log SET status=$4, sent_at=CASE WHEN $4='sent' THEN now() ELSE sent_at END
     WHERE pool_id=$1 AND kind=$2 AND ref=$3`,
    [poolId, kind, ref, status],
  );
  try {
    await sendEmail({ ...message, idempotencyKey: key });
    await mark('sent');
    return true;
  } catch (err) {
    if (err.status === 409 && err.code === 'invalid_idempotent_request') {
      // Resend already took an email under this key (sent before the restart), so don't send another.
      console.warn(`[email] ${kind} ${ref} for pool ${poolId}: already sent before a restart`);
      await mark('sent');
      return true;
    }
    console.warn(`[email] ${kind} ${ref} for pool ${poolId}: ${err.message}`);
    // Resend is still working on an earlier request with this key: leave it reserved and look again later.
    if (err.status === 409 && err.code === 'concurrent_idempotent_requests') return false;
    await mark('failed');
    return false;
  }
}

function page(paragraphs, footer) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px">${p}</p>`).join('');
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#0f1a33;max-width:520px">${body}`
    + `<p style="margin:24px 0 0;font-size:13px;color:#64748b">${footer}</p></div>`;
}

export function winnerEmail({ pool, result, playerName, to }) {
  const link = `${SITE_URL}/p/${pool.slug}`;
  const score = !result.score ? null : `${pool.away_team} ${result.score.away}, ${pool.home_team} ${result.score.home}`;
  const payout = pool.price_cents > 0 && result.amount > 0 ? money(result.amount) : null;
  const subject = `You're the ${result.label} winner in ${pool.name}`;
  const footer = 'You left this address when you joined the board on GotSquares.';
  const lines = [
    `Hi ${playerName},`,
    `You are the ${result.label} winner in ${pool.name}.`,
    score ? `Score: ${score}` : result.detail,
    payout ? `Payout: ${payout}. The commissioner pays winners directly.` : null,
    'See the board:',
  ].filter(Boolean);
  return {
    to,
    subject,
    text: `${lines.join('\n\n')}\n${link}\n\n${footer}\n`,
    html: page(
      [
        `Hi ${esc(playerName)},`,
        `You are the <b>${esc(result.label)}</b> winner in <b>${esc(pool.name)}</b>.`,
        score ? `Score: ${esc(score)}` : esc(result.detail),
        payout ? `Payout: <b>${payout}</b>. The commissioner pays winners directly.` : null,
        `<a href="${esc(link)}" style="color:#15803d;font-weight:700">See the board</a>`,
      ].filter(Boolean),
      esc(footer),
    ),
  };
}

// The commissioner's message, kept as plain text: escaped for HTML, with line breaks kept.
const paragraphsOf = (text) => String(text).split(/\n{2,}/).map((p) => esc(p).replace(/\n/g, '<br>'));

export function announcementEmail({ pool, body, author, to, unsubscribeUrl, oneClickUrl = unsubscribeUrl }) {
  const link = `${SITE_URL}/p/${pool.slug}`;
  const from = author || 'The commissioner';
  const subject = `Update from ${pool.name}`;
  const footer = `You're getting this because you asked for updates when you joined ${pool.name}. Replies go to the commissioner.`;
  return {
    to,
    subject,
    text: `${from} posted an update on ${pool.name}:\n\n${body}\n\nSee the board:\n${link}\n\n${footer}\nStop updates from this board: ${unsubscribeUrl}\n`,
    html: page(
      [
        `<b>${esc(from)}</b> posted an update on <b>${esc(pool.name)}</b>:`,
        `<span style="display:block;border-left:3px solid #22c55e;padding:4px 0 4px 12px">${paragraphsOf(body).join('<br><br>')}</span>`,
        `<a href="${esc(link)}" style="color:#15803d;font-weight:700">See the board</a>`,
      ],
      `${esc(footer)} <a href="${esc(unsubscribeUrl)}" style="color:#64748b">Stop updates from this board</a>.`,
    ),
    headers: {
      'List-Unsubscribe': `<${oneClickUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

// Pace sends to stay under the email provider's rate limit.
const SEND_GAP_MS = Math.max(0, Number(process.env.ANNOUNCE_SEND_GAP_MS ?? 600));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export const unsubValue = (poolId, key) => `unsub:${poolId}:${key}`;
export function unsubscribeLinks(pool, key) {
  const q = `k=${encodeURIComponent(key)}&t=${signValue(unsubValue(pool.id, key))}`;
  return { page: `${SITE_URL}/p/${pool.slug}/unsubscribe?${q}`, oneClick: `${SITE_URL}/api/pools/${pool.slug}/unsubscribe?${q}` };
}

// Emails one announcement to every player who opted in, once per player, with replies to the
// commissioner. Safe to run again: players already emailed are skipped, so a send cut off by a
// restart resumes where it stopped.
export async function sendAnnouncementEmails({ announcementId, audit, notify }) {
  const { rows: found } = await query(
    `SELECT a.*, p.slug, p.name AS pool_name, u.email AS owner_email FROM announcements a
     JOIN pools p ON p.id = a.pool_id LEFT JOIN users u ON u.id = p.owner_id WHERE a.id = $1`,
    [announcementId],
  );
  const a = found[0];
  if (!a || !a.email_pending) return 0;
  const pool = { id: a.pool_id, slug: a.slug, name: a.pool_name };
  const { rows } = await query(
    `SELECT DISTINCT ON (player_key) player_key, player_name, TRIM(contact) AS contact FROM (
       SELECT player_key, player_name, contact, claimed_at, pool_id, updates_ok FROM squares WHERE pool_id=$1
       UNION ALL SELECT player_key, player_name, contact, claimed_at, pool_id, updates_ok FROM prop_entries WHERE pool_id=$1
     ) recipients WHERE pool_id = $1 AND updates_ok ORDER BY player_key, claimed_at DESC`,
    [pool.id],
  );
  const recipients = rows.filter((r) => isEmail(r.contact));
  for (const r of recipients) {
    const ref = `${announcementId}:${r.player_key}`;
    const key = await claimSend(pool.id, 'announcement', ref, r.contact);
    if (!key) continue;
    const links = unsubscribeLinks(pool, r.player_key);
    const message = {
      ...announcementEmail({ pool, body: a.body, author: a.author, to: r.contact, unsubscribeUrl: links.page, oneClickUrl: links.oneClick }),
      replyTo: isEmail(a.owner_email) ? a.owner_email : undefined,
    };
    await deliver(pool.id, 'announcement', ref, key, message);
    if (SEND_GAP_MS) await pause(SEND_GAP_MS);
  }
  const { rows: tally } = await query(
    `SELECT COUNT(*)::int AS n FROM email_log WHERE pool_id = $1 AND kind = 'announcement' AND ref LIKE $2 AND status = 'sent'`,
    [pool.id, `${announcementId}:%`],
  );
  const sent = tally[0].n;
  await query('UPDATE announcements SET emailed = $2, email_pending = false WHERE id = $1', [announcementId, sent]);
  await audit({ query }, pool.id, 'email', 'announcement_email', { sent, total: recipients.length });
  notify(pool.slug);
  return sent;
}

// Picks up emailed announcements a restart cut off partway through.
export async function resumeAnnouncementEmails(deps) {
  const { rows } = await query(
    `SELECT id FROM announcements WHERE email_pending
       AND created_at <= now() - $1::bigint * interval '1 millisecond' AND created_at > now() - interval '${RECLAIM_WINDOW_HOURS} hours'`,
    [STALE_MS],
  );
  for (const { id } of rows) await sendAnnouncementEmails({ announcementId: id, ...deps });
}

const hoursText = (secs) => {
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const h = Math.round(mins / 60);
  return `${h} hour${h === 1 ? '' : 's'}`;
};

export function reminderEmail({ pool, claimed, secsLeft, to, ownerName }) {
  const capacity = slotCount(pool);
  const open = capacity - claimed;
  const props = pool.game_type === 'props';
  const unit = pool.game_type && pool.game_type !== 'squares' ? 'slot' : 'square';
  const shareLink = `${SITE_URL}/p/${pool.slug}`;
  const manageLink = `${SITE_URL}/admin/p/${pool.slug}`;
  const subject = props ? pool.name + ' picks close soon' : `${pool.name} has ${open} open ${unit}${open === 1 ? '' : 's'}`;
  const next = props ? 'Entries lock automatically at kickoff.' : pool.auto_draw
    ? 'Auto-draw is on, so the draw starts as soon as the last spot is claimed, or at kickoff if any spots are claimed. You can also draw now from the board page.'
    : 'When you are ready, start the draw from the board page. Any open spots stay unclaimed.';
  const footer = 'GotSquares sends one reminder per board before the game.';
  const hi = ownerName ? `Hi ${ownerName},` : 'Hi,';
  const lead = props ? `${pool.name} has ${claimed} entries and starts in about ${hoursText(secsLeft)}.` : `${pool.name} starts in about ${hoursText(secsLeft)}, and ${open} of ${capacity} ${unit}s are still open.`;
  return {
    to,
    subject,
    text: `${hi}\n\n${lead}\n\nShare the link again:\n${shareLink}\n\n${next}\n\nManage the board:\n${manageLink}\n\n${footer}\n`,
    html: page(
      [
        esc(hi),
        esc(lead),
        `Share the link again: <a href="${esc(shareLink)}" style="color:#15803d;font-weight:700">${esc(shareLink)}</a>`,
        esc(next),
        `<a href="${esc(manageLink)}" style="color:#15803d;font-weight:700">Manage the board</a>`,
      ],
      esc(footer),
    ),
  };
}

export async function sendWinnerEmails({ audit, notify }) {
  const { rows: pools } = await query(
    `SELECT p.* FROM pools p
     WHERE p.email_winners AND p.activated AND (
       (p.game_type IN ('props','mvp') AND p.result_at <= now() - $1::int * interval '1 millisecond'
        AND p.result_at > now() - interval '${WINNER_WINDOW_HOURS} hours')
       OR (p.game_type IN ('squares','margin') AND p.drawn_at IS NOT NULL
       AND p.id IN (
         SELECT pool_id FROM scores
         WHERE updated_at <= now() - $1::int * interval '1 millisecond'
           AND updated_at > now() - interval '${WINNER_WINDOW_HOURS} hours'
       )))`,
    [SETTLE_MS],
  );
  for (const pool of pools) {
    const [sq, sc] = await Promise.all([
      pool.game_type === 'props' ? entriesFor({ query }, pool.id).then(rows => ({ rows })) :
      query('SELECT * FROM squares WHERE pool_id = $1', [pool.id]),
      query(
        `SELECT *, (updated_at <= now() - $2::int * interval '1 millisecond'
                    AND updated_at > now() - interval '${WINNER_WINDOW_HOURS} hours') AS ready
         FROM scores WHERE pool_id = $1`,
        [pool.id, SETTLE_MS],
      ),
    ]);
    const ready = new Set(sc.rows.filter((r) => r.ready).map((r) => r.period));
    const byIdx = new Map(sq.rows.map((s) => [s.idx, s]));
    const questions = pool.game_type === 'props' ? await questionsFor({ query }, pool.id) : [];
    const { results } = resultsFor(pool, sq.rows, sc.rows, questions);
    let sent = false;
    for (const result of results) {
      if (!result.winner || (result.score && !ready.has(result.period))) continue;
      const square = byIdx.get(result.winner.idx);
      if (!square) continue;
      // A matching name alone cannot identify the winner.
      if (!isEmail(square.contact)) continue;
      const to = square.contact.trim();
      const ref = `${result.period}:${result.winner.idx}`;
      const key = await claimSend(pool.id, 'winner', ref, to);
      if (!key) continue;
      if (await deliver(pool.id, 'winner', ref, key, winnerEmail({ pool, result, playerName: square.player_name, to }))) {
        await audit({ query }, pool.id, 'email', 'winner_email', { period: result.period, square: result.winner.idx, player: square.player_name });
        sent = true;
      }
    }
    if (sent) notify(pool.slug);
  }
}

export async function sendBoardReminders({ audit, notify }) {
  const { rows } = await query(
    `SELECT p.*, u.email AS owner_email, u.name AS owner_name,
       (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id) +
       (SELECT COUNT(*)::int FROM prop_entries e WHERE e.pool_id=p.id) AS claimed,
       EXTRACT(EPOCH FROM (p.game_time - now()))::int AS secs_left
     FROM pools p JOIN users u ON u.id = p.owner_id
     WHERE p.activated AND p.status = 'open' AND p.drawn_at IS NULL AND p.game_time IS NOT NULL
       AND p.game_time > now() AND p.game_time <= now() + $1::bigint * interval '1 millisecond'
       AND p.created_at <= now() - $2::bigint * interval '1 millisecond'
       AND NOT EXISTS (SELECT 1 FROM email_log e WHERE e.pool_id = p.id AND e.kind = 'reminder' AND e.status = 'sent')`,
    [REMINDER_LEAD_MS, REMINDER_MIN_AGE_MS],
  );
  for (const pool of rows) {
    if ((pool.game_type !== 'props' && pool.claimed >= slotCount(pool)) || !isEmail(pool.owner_email)) continue;
    const key = await claimSend(pool.id, 'reminder', 'open-squares', pool.owner_email);
    if (!key) continue;
    const message = reminderEmail({ pool, claimed: pool.claimed, secsLeft: pool.secs_left, to: pool.owner_email, ownerName: pool.owner_name });
    if (await deliver(pool.id, 'reminder', 'open-squares', key, message)) {
      await audit({ query }, pool.id, 'email', 'reminder_email', pool.game_type === 'props' ? { entries: pool.claimed } : { open: slotCount(pool) - pool.claimed });
      notify(pool.slug);
    }
  }
}

async function awardReminders() {
  const { rows } = await query(`SELECT p.*, u.email FROM pools p JOIN users u ON p.owner_id=u.id
    WHERE p.activated AND p.game_type='mvp' AND p.award IS NULL AND (
      (p.status='final' AND p.drawn_at IS NOT NULL) OR
      (p.status='open' AND p.config->>'award'='Super Bowl MVP' AND p.config->'candidates'='[]'::jsonb
        AND now() >= '2027-02-01 14:00:00+00' AND now() < '2027-02-14 23:00:00+00'))`);
  for (const pool of rows) {
    const final = pool.status === 'final';
    const ref = final ? 'award' : 'roster';
    const key = await claimSend(pool.id, 'reminder', ref, pool.email);
    if (!key) continue;
    const subject = (final ? 'Choose the winner for ' : 'Finish your player list for ') + pool.name;
    const url = SITE_URL + '/admin/p/' + pool.slug;
    await deliver(pool.id, 'reminder', ref, key, { to: pool.email, subject, text: subject + '\n' + url,
      html: page([esc(subject), '<a href="' + esc(url) + '">Manage board</a>'], 'GotSquares') });
  }
}

let running = false;
export async function runEmailJobs(deps) {
  if (running || !emailEnabled()) return;
  running = true;
  try {
    await awardReminders().catch(err => console.warn('[email] awards:', err.message));
    await sendWinnerEmails(deps).catch((err) => console.warn('[email] winners:', err.message));
    await sendBoardReminders(deps).catch((err) => console.warn('[email] reminders:', err.message));
    await resumeAnnouncementEmails(deps).catch((err) => console.warn('[email] announcements:', err.message));
  } finally {
    running = false;
  }
}
