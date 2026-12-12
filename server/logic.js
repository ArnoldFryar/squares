import { bucket } from '../shared/games.js';
import crypto from 'node:crypto';
import { PERIOD_LABELS, periodsFor } from '../shared/scoring.js';

// Deterministic shuffle from a seed so any draw can be re-verified later.
// For each axis, Fisher-Yates using HMAC-SHA256(seed, `${axis}:${i}`) as randomness.
export function digitsFromSeed(seed, axis) {
  return shuffleFromSeed(seed, axis, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
}

export function shuffleFromSeed(seed, axis, values) {
  const arr = [...values];
  for (let i = arr.length - 1; i > 0; i--) {
    const h = crypto.createHmac('sha256', seed).update(`${axis}:${i}`).digest();
    const r = h.readUInt32BE(0) % (i + 1);
    [arr[i], arr[r]] = [arr[r], arr[i]];
  }
  return arr;
}

export function newDraw() {
  const seed = crypto.randomBytes(32).toString('hex');
  return { seed, rows: digitsFromSeed(seed, 'rows'), cols: digitsFromSeed(seed, 'cols') };
}

// Columns (top) = away team, rows (side) = home team.
export function winningIndex(pool, home, away) {
  if (pool.game_type === 'margin') {
    const idx = pool.slot_map?.indexOf(bucket(pool.config.range, home, away));
    return idx >= 0 ? idx : null;
  }
  if (!pool.row_digits || !pool.col_digits) return null;
  const r = pool.row_digits.indexOf(((home % 10) + 10) % 10);
  const c = pool.col_digits.indexOf(((away % 10) + 10) % 10);
  if (r < 0 || c < 0) return null;
  return r * 10 + c;
}

export function computeResults(pool, squares, scores) {
  const claimed = squares.length;
  const pot = claimed * pool.price_cents;
  const collected = squares.filter((s) => s.paid).length * pool.price_cents;
  const byIdx = new Map(squares.map((s) => [s.idx, s]));
  const byPeriod = new Map(scores.map((s) => [s.period, s]));
  const regulation = byPeriod.get('q4');
  const mergeRegulation = pool.scoring_format === 'overtime' && !!regulation && regulation.home !== regulation.away;
  const results = periodsFor(pool.league, pool.scoring_format).map((period) => {
    const sc = byPeriod.get(period);
    const merged = period === 'q4' && mergeRegulation;
    const pct = Number(pool.payouts?.[period] || 0)
      + (period === 'final' && mergeRegulation ? Number(pool.payouts?.q4 || 0) : 0);
    const amount = Math.round((pot * pct) / 100);
    if (!sc) {
      const pending = pool.game_state?.pending?.includes(period) || false;
      return { period, label: PERIOD_LABELS[period], pct, amount, score: null, winner: null, pending };
    }
    const idx = merged || pct === 0 ? null : winningIndex(pool, sc.home, sc.away);
    const sq = idx == null ? null : byIdx.get(idx);
    return {
      period,
      label: PERIOD_LABELS[period],
      pct,
      amount,
      ...(merged ? { merged: true } : {}),
      score: { home: sc.home, away: sc.away, source: sc.source },
      winner: idx == null ? null : { idx, name: sq ? sq.player_name : null },
    };
  });
  return { pot, collected, claimed, results };
}

export function slugify(name) {
  const base = String(name || 'pool')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'pool';
  return `${base}-${crypto.randomBytes(3).toString('hex')}`;
}

export const playerKey = (name) => String(name).trim().toLowerCase().replace(/\s+/g, ' ');
export const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
