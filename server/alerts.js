// Email alerts sent by a background job (needs RESEND_API_KEY):
//  - winner emails: when a period's score settles, the winning square's player gets an email,
//    if they left an email address when they claimed.
//  - board reminders: a few hours before kickoff, the commissioner hears about a board that
//    still has open squares.
// Every email is recorded in email_log first, so each one goes out once even across restarts.
import { query } from './db.js';
import { emailEnabled, sendEmail } from './email.js';
import { computeResults } from './logic.js';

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

export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());
const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (cents) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

// Reserve a send. Returns true if this caller should send it now: a new entry, or a failed one with tries left.
export async function claimSend(poolId, kind, ref, recipient) {
  const { rows } = await query(
    `INSERT INTO email_log (pool_id, kind, ref, recipient) VALUES ($1,$2,$3,$4)
     ON CONFLICT (pool_id, kind, ref) DO UPDATE SET status='sending', attempts=email_log.attempts+1, recipient=$4
       WHERE email_log.status='failed' AND email_log.attempts < ${MAX_ATTEMPTS}
     RETURNING pool_id`,
    [poolId, kind, ref, recipient],
  );
  return rows.length > 0;
}

export async function deliver(poolId, kind, ref, message) {
  try {
    await sendEmail(message);
    await query(`UPDATE email_log SET status='sent', sent_at=now() WHERE pool_id=$1 AND kind=$2 AND ref=$3`, [poolId, kind, ref]);
    return true;
  } catch (err) {
    console.warn(`[email] ${kind} ${ref} for pool ${poolId}: ${err.message}`);
    await query(`UPDATE email_log SET status='failed' WHERE pool_id=$1 AND kind=$2 AND ref=$3`, [poolId, kind, ref]);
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
  const score = `${pool.away_team} ${result.score.away}, ${pool.home_team} ${result.score.home}`;
  const payout = pool.price_cents > 0 && result.amount > 0 ? money(result.amount) : null;
  const subject = `You're the ${result.label} winner in ${pool.name}`;
  const footer = 'You left this address when you claimed a square on GotSquares.';
  const lines = [
    `Hi ${playerName},`,
    `Your square is the ${result.label} winner in ${pool.name}.`,
    `Score: ${score}`,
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
        `Your square is the <b>${esc(result.label)}</b> winner in <b>${esc(pool.name)}</b>.`,
        `Score: ${esc(score)}`,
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
  const footer = `You're getting this because you asked for updates when you claimed a square in ${pool.name}. Replies go to the commissioner.`;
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

// Emails one announcement to every player who opted in, once per player. Runs after the request returns.
export async function sendAnnouncementEmails({ pool, announcementId, body, author, replyTo, unsubscribeLinks, audit, notify }) {
  const { rows } = await query(
    `SELECT DISTINCT ON (player_key) player_key, player_name, TRIM(contact) AS contact FROM squares
     WHERE pool_id = $1 AND updates_ok ORDER BY player_key, claimed_at DESC`,
    [pool.id],
  );
  const recipients = rows.filter((r) => isEmail(r.contact));
  let sent = 0;
  for (const r of recipients) {
    const ref = `${announcementId}:${r.player_key}`;
    if (!(await claimSend(pool.id, 'announcement', ref, r.contact))) continue;
    const links = unsubscribeLinks(r.player_key);
    const message = { ...announcementEmail({ pool, body, author, to: r.contact, unsubscribeUrl: links.page, oneClickUrl: links.oneClick }), replyTo };
    if (await deliver(pool.id, 'announcement', ref, message)) sent += 1;
    if (SEND_GAP_MS) await pause(SEND_GAP_MS);
  }
  await query('UPDATE announcements SET emailed = $2 WHERE id = $1', [announcementId, sent]);
  await audit({ query }, pool.id, 'email', 'announcement_email', { sent, total: recipients.length });
  notify(pool.slug);
  return sent;
}

const hoursText = (secs) => {
  const mins = Math.max(1, Math.round(secs / 60));
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'}`;
  const h = Math.round(mins / 60);
  return `${h} hour${h === 1 ? '' : 's'}`;
};

export function reminderEmail({ pool, claimed, secsLeft, to, ownerName }) {
  const open = 100 - claimed;
  const shareLink = `${SITE_URL}/p/${pool.slug}`;
  const manageLink = `${SITE_URL}/admin/p/${pool.slug}`;
  const subject = `${pool.name} has ${open} open square${open === 1 ? '' : 's'}`;
  const next = pool.auto_draw
    ? 'Auto-draw is on, so the numbers draw as soon as the last square is claimed. You can also draw now from the board page.'
    : 'When you are ready, draw the numbers from the board page. Any open squares stay unclaimed.';
  const footer = 'GotSquares sends one reminder per board when it still has open squares before the game.';
  const hi = ownerName ? `Hi ${ownerName},` : 'Hi,';
  const lead = `${pool.name} starts in about ${hoursText(secsLeft)}, and ${open} of 100 squares are still open.`;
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
     WHERE p.email_winners AND p.activated AND p.drawn_at IS NOT NULL
       AND p.id IN (
         SELECT pool_id FROM scores
         WHERE updated_at <= now() - $1::int * interval '1 millisecond'
           AND updated_at > now() - interval '${WINNER_WINDOW_HOURS} hours'
       )`,
    [SETTLE_MS],
  );
  for (const pool of pools) {
    const [sq, sc] = await Promise.all([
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
    const { results } = computeResults(pool, sq.rows, sc.rows);
    let sent = false;
    for (const result of results) {
      if (!ready.has(result.period) || !result.winner || !result.score) continue;
      const square = byIdx.get(result.winner.idx);
      if (!square) continue;
      const to = isEmail(square.contact)
        ? square.contact.trim()
        : sq.rows.find((s) => s.player_key === square.player_key && isEmail(s.contact))?.contact.trim();
      if (!to) continue;
      const ref = `${result.period}:${result.winner.idx}`;
      if (!(await claimSend(pool.id, 'winner', ref, to))) continue;
      if (await deliver(pool.id, 'winner', ref, winnerEmail({ pool, result, playerName: square.player_name, to }))) {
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
       (SELECT COUNT(*)::int FROM squares s WHERE s.pool_id = p.id) AS claimed,
       EXTRACT(EPOCH FROM (p.game_time - now()))::int AS secs_left
     FROM pools p JOIN users u ON u.id = p.owner_id
     WHERE p.activated AND p.status = 'open' AND p.drawn_at IS NULL AND p.game_time IS NOT NULL
       AND p.game_time > now() AND p.game_time <= now() + $1::bigint * interval '1 millisecond'
       AND p.created_at <= now() - $2::bigint * interval '1 millisecond'
       AND NOT EXISTS (SELECT 1 FROM email_log e WHERE e.pool_id = p.id AND e.kind = 'reminder' AND e.status <> 'failed')`,
    [REMINDER_LEAD_MS, REMINDER_MIN_AGE_MS],
  );
  for (const pool of rows) {
    if (pool.claimed >= 100 || !isEmail(pool.owner_email)) continue;
    if (!(await claimSend(pool.id, 'reminder', 'open-squares', pool.owner_email))) continue;
    const message = reminderEmail({ pool, claimed: pool.claimed, secsLeft: pool.secs_left, to: pool.owner_email, ownerName: pool.owner_name });
    if (await deliver(pool.id, 'reminder', 'open-squares', message)) {
      await audit({ query }, pool.id, 'email', 'reminder_email', { open: 100 - pool.claimed });
      notify(pool.slug);
    }
  }
}

let running = false;
export async function runEmailJobs(deps) {
  if (running || !emailEnabled()) return;
  running = true;
  try {
    await sendWinnerEmails(deps).catch((err) => console.warn('[email] winners:', err.message));
    await sendBoardReminders(deps).catch((err) => console.warn('[email] reminders:', err.message));
  } finally {
    running = false;
  }
}
