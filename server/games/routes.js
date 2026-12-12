import crypto from 'node:crypto';
import { tx, query } from '../db.js';
import { playerKey, hashToken } from '../logic.js';
import { fetchEvent, nflRoster } from '../scores.js';
import { isEmail } from '../alerts.js';
import { readConfig } from './index.js';
import { check, questionsFor, saveQuestions, locked } from './props.js';

export async function partyBoards(slug) {
  if (!slug) return [];
  const { rows } = await query(`SELECT name, slug, game_type AS "gameType",
    CASE WHEN game_type='props' AND status='open' AND game_time<=now() THEN 'locked' ELSE status END AS status, game_time AS "gameTime",
    away_team AS away, home_team AS home, price_cents AS "priceCents"
    FROM pools WHERE party_slug=$1 AND activated ORDER BY id`, [slug]);
  return rows;
}

export function publicGames(app, { audit, notify, cleanText }) {
  app.get('/api/party/:slug', async (req, res) => {
    const boards = await partyBoards(req.params.slug);
    check(boards.length, 'Party unavailable.', 404);
    res.json({ boards });
  });

  app.post('/api/pools/:slug/entry', async (req, res) => {
    const { slug } = req.params;
    const body = req.body || {};
    const name = cleanText(body.name, 40);
    const key = playerKey(name);
    const contact = cleanText(body.contact, 80);
    const token = body.token || crypto.randomBytes(24).toString('base64url');
    check(name && typeof token === 'string' && token.length >= 24, 'Enter a name and use the device you joined on.');
    check(Number.isInteger(body.tiebreaker) && body.tiebreaker >= 0 && body.tiebreaker <= 2000, 'Enter a total points prediction.');
    await tx(async q => {
      const pool = (await q.query('SELECT * FROM pools WHERE slug=$1 FOR UPDATE', [slug])).rows[0];
      check(pool?.game_type === 'props' && pool.activated, 'This sheet is unavailable.', 404);
      check(!locked(pool), 'Picks are locked.', 409);
      const questions = await questionsFor(q, pool.id);
      check(body.revision === pool.config.revision, 'Questions changed. Reload the sheet.', 409);
      check(Array.isArray(body.picks) && body.picks.length === questions.length &&
        questions.every(({ idx, options }) => Number.isInteger(body.picks[idx]) && options[body.picks[idx]]),
      'Pick one answer for every question.');
      const { rows } = await q.query(`INSERT INTO prop_entries
        (pool_id,player_key,player_name,contact,claim_token,tiebreaker,updates_ok) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (pool_id, player_key) DO UPDATE SET tiebreaker=$6, contact=$4, updates_ok=$7, updated_at=now()
        WHERE prop_entries.claim_token=$5 RETURNING id`,
      [pool.id, key, name, contact, hashToken(token), body.tiebreaker, !!(body.updates && isEmail(contact))]);
      check(rows.length, 'Name taken. Use your original device or add a last initial.', 409);
      await q.query(`INSERT INTO prop_picks (entry_id, question_idx, pick)
        SELECT $1, n-1, pick FROM unnest($2::smallint[]) WITH ORDINALITY AS t(pick,n)
        ON CONFLICT (entry_id,question_idx) DO UPDATE SET pick=excluded.pick`, [rows[0].id, body.picks]);
      if (!pool.config_locked) await q.query('UPDATE pools SET config_locked=true WHERE id=$1', [pool.id]);
      await audit(q, pool.id, name, 'save_entry');
    });
    notify(slug);
    res.json({ token });
  });
}

export function adminGames(app, { editPool, audit, adminPool }) {
  app.get('/api/admin/roster', async (req, res) => {
    const ids = [req.query.home, req.query.away];
    check(ids.every(id => /^\d{1,6}$/.test(id)), 'Choose a scheduled NFL game.');
    try {
      res.json({ players: await nflRoster(ids) });
    } catch {
      res.status(502).json({ error: 'Roster unavailable. Enter names manually.' });
    }
  });

  app.put('/api/admin/pools/:slug/game', async (req, res) => {
    const current = await adminPool(req, res);
    if (!current) return;
    check(/^\d{1,20}$/.test(req.body?.id), 'Select a scheduled game.');
    const event = await fetchEvent(current.league, req.body.id);
    check(event.state === 'pre' && new Date(event.date) > new Date(), 'Select an upcoming game.');
    return editPool(async (q, pool) => {
      check(!pool.espn_event_id && !pool.drawn_at && !pool.config_locked && pool.status === 'open'
        && !pool.party_slug && !locked(pool), 'Attach a game before sharing or grouping this board.');
      const used = await q.query('SELECT 1 FROM squares WHERE pool_id=$1 UNION ALL SELECT 1 FROM scores WHERE pool_id=$1', [pool.id]);
      check(!used.rows.length, 'This board already has claims or scores.');
      await q.query(`UPDATE pools SET espn_event_id=$2, game_time=$3, home_team=$4, home_abbr=$5,
        home_color=$6, away_team=$7, away_abbr=$8, away_color=$9, home_id=$10, away_id=$11 WHERE id=$1`,
      [pool.id, event.id, event.date, event.home.name, event.home.abbr, event.home.color,
        event.away.name, event.away.abbr, event.away.color, event.home.id, event.away.id]);
      await audit(q, pool.id, 'commissioner', 'attach_game', { game: event.id });
    })(req, res);
  });

  app.put(['/api/admin/pools/:slug/config', '/api/admin/pools/:slug/candidates', '/api/admin/pools/:slug/questions'],
    editPool(async (q, pool, req) => {
      check(pool.game_type !== 'squares' && !pool.drawn_at && !pool.config_locked && !locked(pool),
        'Settings lock when the first player joins.', 409);
      let config = readConfig(pool.game_type, req.body);
      if (config.questions) {
        await saveQuestions(q, pool.id, config.questions);
        config = { revision: crypto.randomUUID() };
      }
      await q.query('UPDATE pools SET config=$2 WHERE id=$1', [pool.id, config]);
      await audit(q, pool.id, 'commissioner', 'update_game');
    }));

  app.post('/api/admin/pools/:slug/award', editPool(async (q, pool, req) => {
    const award = req.body?.winner;
    check(pool.game_type === 'mvp' && pool.activated && pool.drawn_at && pool.slot_map.includes(award),
      'Draw the slots and select a valid winner.');
    if (pool.award === award) return;
    await q.query("UPDATE pools SET award=$2,status='final',result_at=now() WHERE id=$1", [pool.id, award]);
    await audit(q, pool.id, 'commissioner', 'award', { winner: award, previous: pool.award });
  }));

  app.post('/api/admin/pools/:slug/grade', editPool(async (q, pool, req) => {
    check(pool.game_type === 'props' && pool.activated && locked(pool), 'Lock the sheet before grading.');
    const { idx, answer, voided } = req.body || {};
    const question = (await questionsFor(q, pool.id))[idx];
    check(Number.isInteger(idx) && question, 'Choose a question.');
    if (question.kind === 'manual' && !voided) check(answer === null || (Number.isInteger(answer) && question.options[answer]), 'Invalid answer.');
    await q.query('UPDATE prop_questions SET answer=$3, voided=$4, graded_at=now() WHERE pool_id=$1 AND idx=$2',
      [pool.id, idx, question.kind === 'manual' && !voided ? answer : null, !!voided]);
    await q.query("UPDATE pools SET status=CASE WHEN status='open' THEN 'locked' ELSE status END,result_at=now() WHERE id=$1", [pool.id]);
    await audit(q, pool.id, 'commissioner', 'grade', { idx, answer, voided });
  }));
}
