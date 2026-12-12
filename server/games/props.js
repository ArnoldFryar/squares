import { kinds, optionsFor, hasLine } from '../../shared/games.js';
import { PERIOD_LABELS } from '../../shared/scoring.js';

export function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}

export const locked = pool => pool.status !== 'open'
  || (pool.game_time && new Date(pool.game_time).getTime() <= Date.now())
  || ['in', 'post'].includes(pool.game_state?.state);

export function validateQuestions(list) {
  check(Array.isArray(list) && list.length >= 1 && list.length <= 40, 'Use 1 to 40 questions.');
  return list.map(q => {
    check(q && typeof q.kind === 'string' && Object.hasOwn(kinds, q.kind), 'Choose a question type.');
    const prompt = String(q.prompt || '').trim();
    check(prompt && prompt.length <= 180, 'Enter a prompt of up to 180 characters.');
    check(Number.isInteger(q.points) && q.points >= 1 && q.points <= 100, 'Use 1 to 100 points.');
    const options = q.kind === 'manual' ? q.options : optionsFor(q.kind);
    check(Array.isArray(options) && options.length >= 2 && options.length <= 10
      && options.every(o => typeof o === 'string' && o.trim() && o.length <= 60)
      && new Set(options.map(o => o.trim().toLowerCase())).size === options.length,
    'Enter 2 to 10 distinct choices per question.');
    const line = hasLine(q.kind) ? q.line : null;
    if (hasLine(q.kind)) check(Number.isFinite(line) && line % 1 === 0.5 && line < 2000, 'Use a half-point line such as 47.5.');
    return { prompt, options: options.map(o => o.trim()), kind: q.kind, line, points: q.points };
  });
}

export async function saveQuestions(q, id, questions) {
  await q.query('DELETE FROM prop_questions WHERE pool_id=$1', [id]);
  await q.query(`INSERT INTO prop_questions (pool_id, idx, prompt, kind, options, line, points)
    SELECT $1, idx, prompt, kind, options, line, points
    FROM jsonb_to_recordset($2::jsonb) AS t(idx smallint, prompt text, kind text, options jsonb, line real, points smallint)`,
  [id, JSON.stringify(questions.map((item, idx) => ({ ...item, idx })))]);
}

export async function questionsFor(q, id) {
  return (await q.query('SELECT idx,prompt,kind,options,line,points,answer,voided FROM prop_questions WHERE pool_id=$1 ORDER BY idx', [id])).rows;
}

export async function entriesFor(q, id) {
  return (await q.query(`SELECT e.*, e.id AS idx, array_agg(p.pick ORDER BY p.question_idx) AS picks
    FROM prop_entries e JOIN prop_picks p ON p.entry_id=e.id WHERE e.pool_id=$1 GROUP BY e.id ORDER BY e.id`, [id])).rows;
}

// Derive answers from the latest score rows, including manual corrections and cleared scores.
export function answerFor(question, scores) {
  if (question.voided) return null;
  const { kind, line } = question;
  if (kind === 'manual') return question.answer ?? null;
  const period = { half: 'q2', halfTotal: 'q2', overtime: 'q4' }[kind] || 'final';
  const score = scores[period];
  if (!score) return null;
  const delta = score.home - score.away;
  if (kind === 'overtime') return delta === 0 ? 0 : 1;
  if (kind === 'winner' || kind === 'half') return delta === 0 ? 2 : Number(delta > 0);
  const value = kind === 'margin' ? Math.abs(delta) : score.home + score.away;
  return Number(value < line);
}

export function standings(pool, entries, scoreRows, questions) {
  const scores = Object.fromEntries(scoreRows.map(s => [s.period, s]));
  const closed = locked(pool);
  const graded = questions.map(q => ({ ...q, answer: closed ? answerFor(q, scores) : null }));
  const pending = graded.filter(q => !q.voided && q.answer == null).length;
  const complete = Boolean(closed && scores.final && !pending && graded.some(q => !q.voided));
  const pot = entries.length * pool.price_cents;
  const collected = entries.filter(e => e.paid).length * pool.price_cents;
  const leaderboard = closed ? entries.map(e => ({
    idx: e.id, name: e.player_name, picks: e.picks, tiebreaker: e.tiebreaker,
    distance: scores.final ? Math.abs(scores.final.home + scores.final.away - e.tiebreaker) : 0,
    points: graded.reduce((sum, q) => sum + (q.answer === e.picks[q.idx] ? q.points : 0), 0),
  })).sort((a, b) => b.points - a.points || a.distance - b.distance || a.idx - b.idx) : [];

  const results = [];
  const shares = [pool.payouts.place1, pool.payouts.place2, pool.payouts.place3];
  // If fewer than three people enter, move prizes for empty places to first.
  if (leaderboard.length && leaderboard.length < shares.length) {
    for (const spare of shares.splice(leaderboard.length)) shares[0] += spare;
  }
  // Combine occupied places for a tie. Round cumulative shares so cents never exceed the pot.
  const cumulative = n => Math.round(pot * shares.slice(0, n).reduce((a, b) => a + b, 0) / 100);
  for (let i = 0; i < leaderboard.length;) {
    const first = leaderboard[i];
    let end = i + 1;
    while (end < leaderboard.length && first.points === leaderboard[end].points && first.distance === leaderboard[end].distance) end++;
    const amount = cumulative(end) - cumulative(i);
    const pct = shares.slice(i, end).reduce((a, b) => a + b, 0);
    for (let j = i; j < end; j++) {
      const row = leaderboard[j];
      row.rank = i + 1;
      if (complete && pct) {
        row.amount = Math.floor(amount / (end - i)) + Number(j - i < amount % (end - i));
        const period = 'place' + row.rank;
        results.push({ period, label: PERIOD_LABELS[period], pct, amount: row.amount,
          winner: { name: row.name, idx: row.idx }, detail: row.points + ' pts' });
      }
    }
    i = end;
  }
  return { pot, collected, claimed: entries.length, leaderboard, questions: graded, closed, pending, complete, results };
}
