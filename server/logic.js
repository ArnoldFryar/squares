import crypto from 'node:crypto';

export const PERIODS = ['q1', 'q2', 'q3', 'final'];
export const PERIOD_LABELS = { q1: 'End of Q1', q2: 'Halftime', q3: 'End of Q3', final: 'Final' };

// Deterministic shuffle from a seed so any draw can be re-verified later.
// For each axis, Fisher-Yates using HMAC-SHA256(seed, `${axis}:${i}`) as randomness.
export function digitsFromSeed(seed, axis) {
  const arr = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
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
  const periods = Array.isArray(pool.periods) ? pool.periods : PERIODS;
  const results = periods.map((period) => {
    const sc = scores.find((s) => s.period === period);
    const pct = Number(pool.payouts?.[period] || 0);
    const amount = Math.round((pot * pct) / 100);
    if (!sc) return { period, label: PERIOD_LABELS[period], pct, amount, score: null, winner: null };
    const idx = winningIndex(pool, sc.home, sc.away);
    const sq = idx == null ? null : byIdx.get(idx);
    return {
      period,
      label: PERIOD_LABELS[period],
      pct,
      amount,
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
