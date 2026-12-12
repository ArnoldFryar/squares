const STANDARD_PERIODS = ['q1', 'q2', 'q3', 'final'];
const HALF_PERIODS = ['q2', 'final'];
const OVERTIME_PERIODS = ['q1', 'q2', 'q3', 'q4', 'final'];

export const PERIOD_LABELS = { mvp: 'Award', place1: 'First place', place2: 'Second place', place3: 'Third place', q1: 'End of Q1', q2: 'Halftime', q3: 'End of Q3', q4: 'End of regulation', final: 'Final' };
export const PERIOD_SHORT = { mvp: 'MVP', place1: '1st', place2: '2nd', place3: '3rd', q1: 'Q1', q2: 'HALF', q3: 'Q3', q4: 'Q4', final: 'FINAL' };
export const SCORING_FORMATS = { standard: 'Four quarters', overtime: 'Four quarters + overtime' };
export const STANDARD_PAYOUTS = { q1: 20, q2: 20, q3: 20, final: 40 };
export const OVERTIME_PAYOUTS = { q1: 20, q2: 20, q3: 20, q4: 20, final: 20 };

export function periodsFor(league, format) {
  if (league === 'ncaab') return HALF_PERIODS;
  return format === 'overtime' ? OVERTIME_PERIODS : STANDARD_PERIODS;
}

export function defaultPayouts(league, format) {
  if (league === 'ncaab') return { q2: 50, final: 50 };
  return format === 'overtime' ? OVERTIME_PAYOUTS : STANDARD_PAYOUTS;
}
