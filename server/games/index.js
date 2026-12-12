import crypto from 'node:crypto';
import { computeResults, newDraw, shuffleFromSeed } from '../logic.js';
import { TYPES, assignments, prizes, slotCount } from '../../shared/games.js';
import { periodsFor } from '../../shared/scoring.js';
import { check, validateQuestions, standings } from './props.js';

export function readConfig(type, input = {}) {
  check(typeof type === 'string' && Object.hasOwn(TYPES, type) && input && typeof input === 'object', 'Choose a board type.');
  if (type === 'margin') {
    const range = input.range ?? 10;
    check([5, 10, 15].includes(range), 'Choose 11, 21 or 31 slots.');
    return { range };
  }
  if (type === 'mvp') {
    const award = String(input.award || 'Super Bowl MVP').trim();
    const names = input.candidates;
    check(award && award.length <= 70, 'Enter an award name.');
    check(Array.isArray(names) && (!names.length || (names.length >= 10 && names.length <= 30))
      && names.every(n => typeof n === 'string' && n.trim() && n.length <= 60)
      && new Set([...names, 'The field'].map(n => n.trim().toLowerCase())).size === names.length + 1,
    'Enter 10 to 30 different players or leave the list empty to finish later. The field is included.');
    return { award, candidates: names.map(n => n.trim()) };
  }
  return type === 'props' ? { questions: validateQuestions(input.questions) } : {};
}

export function drawFor(pool) {
  if (pool.game_type === 'squares') return newDraw();
  const seed = crypto.randomBytes(32).toString('hex');
  check(slotCount(pool), 'Finish the candidate list before drawing.');
  return { seed, slots: shuffleFromSeed(seed, pool.game_type, assignments(pool.game_type, pool.config)) };
}

export function scorePeriods(pool) {
  if (pool.game_type === 'props') return ['q2', 'q4', 'final'];
  return periodsFor(pool.league, pool.scoring_format);
}

export function prizePeriods(pool) {
  return prizes[pool.game_type] ? Object.keys(prizes[pool.game_type]) : scorePeriods(pool);
}

export function resultsFor(pool, entries, scores, questions) {
  if (pool.game_type === 'props') return standings(pool, entries, scores, questions);
  if (pool.game_type !== 'mvp') return computeResults(pool, entries, scores);
  const pot = entries.length * pool.price_cents;
  const collected = entries.filter(row => row.paid).length * pool.price_cents;
  const idx = pool.slot_map?.indexOf(pool.award);
  const winner = idx >= 0 ? { idx, name: entries.find(e => e.idx === idx)?.player_name ?? null } : null;
  const pct = pool.payouts.mvp;
  const result = { period: 'mvp', label: pool.config.award, pct, amount: Math.round(pot * pct / 100),
    detail: pool.award, winner };
  return { pot, collected, claimed: entries.length, results: [result] };
}
