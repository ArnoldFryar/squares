export const TYPES = {
  squares: 'Squares',
  margin: 'Point differential',
  mvp: 'MVP draw',
  props: 'Prop sheet',
};

export const descriptions = {
  squares: 'Claim squares and match the last digit of each score.',
  margin: 'Draw a margin. Win when the score difference matches.',
  mvp: 'Draw a player and see who wins the award.',
  props: 'Make picks before kickoff and climb the leaderboard.',
};

export const prizes = { mvp: { mvp: 100 }, props: { place1: 60, place2: 30, place3: 10 } };

export function assignments(type, config) {
  if (type === 'margin') {
    return Array.from({ length: config.range * 2 + 1 }, (_, i) => i - config.range);
  }
  if (type === 'mvp') return config.candidates.length ? [...config.candidates, 'The field'] : [];
  return [];
}

export function slotCount(pool) {
  if (pool.game_type === 'props') return null;
  if (pool.game_type === 'margin' || pool.game_type === 'mvp') return assignments(pool.game_type, pool.config).length;
  return 100;
}

export function bucket(range, home, away) {
  return Math.max(-range, Math.min(range, home - away));
}

export function slotLabel(pool, idx) {
  if (!pool.slotMap) return 'Slot ' + (idx + 1);
  const value = pool.slotMap[idx];
  if (pool.gameType === 'mvp') return value;
  if (!value) return 'Tie';
  const team = value > 0 ? pool.home : pool.away;
  return team.abbr + ' by ' + Math.abs(value) + (Math.abs(value) === pool.config.range ? '+' : '');
}

export const kinds = {
  winner: 'Game winner', half: 'Halftime leader', total: 'Total points',
  halfTotal: 'First-half total', margin: 'Winning margin', overtime: 'Overtime', manual: 'Custom question',
};
export const hasLine = kind => ['total', 'halfTotal', 'margin'].includes(kind);
export function optionsFor(kind) {
  if (hasLine(kind)) return ['Over', 'Under'];
  if (kind === 'winner' || kind === 'half') return ['Away', 'Home', 'Tie'];
  return ['Yes', 'No'];
}

export function template(size = 10, basketball = false) {
  const questions = [
    ['winner', 'Who wins the game?'],
    ['total', 'Total points at the final buzzer', basketball ? 209.5 : 47.5],
    ['half', 'Who leads at halftime?'],
    ['halfTotal', 'Total points at halftime', basketball ? 104.5 : 23.5],
    ['margin', 'Winning margin', 6.5],
    ['overtime', 'Will the game go to overtime?'],
    ['manual', 'Which team scores first?', ['Away', 'Home']],
    ['manual', 'Which team scores last?', ['Away', 'Home']],
    ['manual', 'Will the final total be even?'],
    ['manual', 'Will the lead change in the second half?'],
    ['manual', 'Coin toss result', ['Heads', 'Tails']],
    ['manual', 'Will the first score be a touchdown?'],
    ['manual', 'Will there be a safety?'],
    ['manual', 'Will there be a two-point conversion?'],
    ['manual', 'Will either team miss an extra point?'],
    ['manual', 'Will a quarterback score a rushing touchdown?'],
    ['manual', 'Will either team score a defensive touchdown?'],
    ['manual', 'Will there be a field goal of 50 yards or more?'],
    ['manual', 'Will the MVP be a quarterback?'],
    ['manual', 'Color of the winning coach’s shower', ['Orange', 'Yellow / green', 'Blue', 'Other / none']],
  ];
  return questions.slice(0, size).map(([kind, prompt, value]) => ({
    kind, prompt, points: 1, options: Array.isArray(value) ? value : optionsFor(kind),
    line: hasLine(kind) ? value : null,
  }));
}
