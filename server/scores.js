// Live scores from the balldontlie API (https://www.balldontlie.io).
// Requires BALLDONTLIE_API_KEY. Each league is its own subscription on balldontlie,
// so requests are paced per league: BALLDONTLIE_RPM_<LEAGUE> (e.g. BALLDONTLIE_RPM_NCAAF=60),
// falling back to BALLDONTLIE_RPM, default 5 (the free tier).

import { periodsFor } from '../shared/scoring.js';

const API = 'https://api.balldontlie.io';

// periods: which payout periods the sport has. Basketball in college plays two halves.
export const LEAGUES = {
  nfl: { label: 'NFL', base: `${API}/nfl/v1`, periods: periodsFor('nfl') },
  ncaaf: { label: 'College Football', base: `${API}/ncaaf/v1`, periods: periodsFor('ncaaf') },
  nba: { label: 'NBA', base: `${API}/v1`, periods: periodsFor('nba') },
  ncaab: { label: 'College Basketball', base: `${API}/ncaab/v1`, periods: periodsFor('ncaab') },
};

export const hasScoresKey = () => !!process.env.BALLDONTLIE_API_KEY;

const COLORS = {
  nfl: {
    ARI: '#97233F', ATL: '#A71930', BAL: '#241773', BUF: '#00338D', CAR: '#0085CA', CHI: '#0B162A', CIN: '#FB4F14', CLE: '#311D00',
    DAL: '#003594', DEN: '#FB4F14', DET: '#0076B6', GB: '#203731', HOU: '#03202F', IND: '#002C5F', JAX: '#006778', KC: '#E31837',
    LV: '#000000', LAC: '#0080C6', LAR: '#003594', MIA: '#008E97', MIN: '#4F2683', NE: '#002244', NO: '#D3BC8D', NYG: '#0B2265',
    NYJ: '#125740', PHI: '#004C54', PIT: '#FFB612', SF: '#AA0000', SEA: '#002244', TB: '#D50A0A', TEN: '#4B92DB', WAS: '#5A1414',
  },
  nba: {
    ATL: '#E03A3E', BOS: '#007A33', BKN: '#000000', CHA: '#1D1160', CHI: '#CE1141', CLE: '#860038', DAL: '#00538C', DEN: '#0E2240',
    DET: '#C8102E', GSW: '#1D428A', HOU: '#CE1141', IND: '#002D62', LAC: '#C8102E', LAL: '#552583', MEM: '#5D76A9', MIA: '#98002E',
    MIL: '#00471B', MIN: '#0C2340', NOP: '#0C2340', NYK: '#F58426', OKC: '#007AC1', ORL: '#0077C0', PHI: '#006BB6', PHX: '#1D1160',
    POR: '#E03A3E', SAC: '#5A2D81', SAS: '#000000', TOR: '#CE1141', UTA: '#002B5C', WAS: '#002B5C',
  },
};

// Colleges have no built-in palette, so give each team a stable color from its abbreviation.
const PALETTE = ['#1d4ed8', '#b91c1c', '#047857', '#7c3aed', '#c2410c', '#0e7490', '#be185d', '#4d7c0f', '#1e3a8a', '#9f1239'];
function stableColor(abbr) {
  let h = 0;
  for (const ch of String(abbr)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// ---- request pacing, one queue per league ----
const queues = new Map();
function paced(league, fn) {
  if (!queues.has(league)) {
    const rpm = Math.max(1, Number(process.env[`BALLDONTLIE_RPM_${league.toUpperCase()}`] || process.env.BALLDONTLIE_RPM || 5));
    queues.set(league, { gapMs: Math.ceil(60000 / rpm) + 250, nextSlot: 0, chain: Promise.resolve() });
  }
  const q = queues.get(league);
  const run = q.chain.then(async () => {
    const wait = q.nextSlot - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    q.nextSlot = Date.now() + q.gapMs;
    return fn();
  });
  q.chain = run.catch(() => {});
  return run;
}

async function getJson(league, path, params = []) {
  const key = process.env.BALLDONTLIE_API_KEY;
  if (!key) throw new Error('Live scores are not set up (BALLDONTLIE_API_KEY is missing)');
  const lg = LEAGUES[league];
  if (!lg) throw new Error('Unknown league');
  const qs = new URLSearchParams(params).toString();
  return paced(league, async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`${lg.base}${path}${qs ? `?${qs}` : ''}`, { signal: ctrl.signal, headers: { Authorization: key } });
      if (res.status === 401) {
        throw Object.assign(new Error(`${lg.label} live scores aren't included in the current scores plan`), { code: 'PLAN' });
      }
      if (res.status === 429) throw new Error('Live scores rate limit hit, retrying shortly');
      if (!res.ok) throw new Error(`Live scores error ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  });
}

// ---- normalization ----
const n = (v) => {
  if (typeof v !== 'number' && (typeof v !== 'string' || !v.trim())) return null;
  const value = Number(v);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
};

function team(league, t) {
  const abbr = t?.abbreviation || (t?.name || 'TBD').slice(0, 4).toUpperCase();
  const color = COLORS[league]?.[abbr] || (league === 'ncaaf' || league === 'ncaab' ? stableColor(abbr) : null);
  return { id: t?.id, name: t?.full_name || t?.name || 'TBD', abbr, color };
}

function lifecycle(g) {
  const s = g.status_state;
  if (s === 'in_progress' || s === 'delayed' || s === 'suspended') return 'in';
  if (s === 'final') return 'post';
  if (s === 'postponed' || s === 'canceled' || s === 'abandoned') return 'off';
  if (!s && /final/i.test(String(g.status || ''))) return 'post';
  return 'pre';
}

// Pull per-league fields into one shape: segment scores, totals, period and labels.
function fields(league, g) {
  switch (league) {
    case 'nfl':
      return {
        home: [1, 2, 3, 4].map((i) => n(g[`home_team_q${i}`])),
        away: [1, 2, 3, 4].map((i) => n(g[`visitor_team_q${i}`])),
        homeScore: n(g.home_team_score),
        awayScore: n(g.visitor_team_score),
        period: null,
        clock: '',
        status: String(g.status || ''),
        date: g.date,
      };
    case 'ncaaf':
      return {
        home: [1, 2, 3, 4].map((i) => n(g[`home_score_q${i}`])),
        away: [1, 2, 3, 4].map((i) => n(g[`away_score_q${i}`])),
        homeScore: n(g.home_score),
        awayScore: n(g.away_score),
        period: g.period == null ? null : Number(g.period),
        clock: g.time || '',
        status: String(g.status || ''),
        date: g.date,
      };
    case 'nba':
      return {
        home: [1, 2, 3, 4].map((i) => n(g[`home_q${i}`])),
        away: [1, 2, 3, 4].map((i) => n(g[`visitor_q${i}`])),
        homeScore: n(g.home_team_score),
        awayScore: n(g.visitor_team_score),
        period: g.period == null ? null : Number(g.period),
        clock: g.time && g.time !== 'Final' ? g.time : '',
        status: String(g.status || ''),
        date: g.datetime || g.date,
      };
    case 'ncaab':
      return {
        home: [n(g.home_score_h1), n(g.home_score_h2)],
        away: [n(g.away_score_h1), n(g.away_score_h2)],
        homeScore: n(g.home_score),
        awayScore: n(g.away_score),
        period: g.period == null ? null : Number(g.period),
        clock: '',
        status: String(g.period_detail || g.status || ''),
        date: g.date,
      };
    default:
      throw new Error('Unknown league');
  }
}

const ORD = { '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, ot: 5 };

export function parseGame(league, g) {
  const f = fields(league, g);
  const reportedState = lifecycle(g);
  const state = league === 'nba' && !g.status_state && !g.postponed && reportedState === 'pre' && f.period > 0
    ? 'in'
    : reportedState;
  const halves = league === 'ncaab';
  const segs = halves ? 2 : 4;
  const text = f.status.toLowerCase();
  // Status text varies ("End of 1st", "End Q1", "2nd Quarter", "Q3 4:12"), so normalize Q1-Q4 to ordinals first.
  const norm = text.replace(/\bq([1-4])\b/g, (_m, d) => ['', '1st', '2nd', '3rd', '4th'][d]);
  const endMatch = norm.match(/end (?:of )?(?:the )?(1st|2nd|3rd|4th)/);
  const curMatch = norm.match(/\b(1st|2nd|3rd|4th|ot)\b/);
  const overtime = /\b(?:ot\d*|\d+ot|overtime)\b/i.test(f.status)
    || (league === 'nfl' && (Number(g.home_team_ot) > 0 || Number(g.visitor_team_ot) > 0));

  // Has segment p (1-based quarter, or half for college basketball) finished?
  const segmentDone = (p) => {
    if (state === 'post') return true;
    if (state !== 'in') return false;
    if (/halftime|^half$|end of (?:the )?1st half/.test(norm)) return halves ? p <= 1 : p <= 2;
    if (endMatch) return p <= ORD[endMatch[1]];
    if (f.period != null && f.period > 0) return f.period > p;
    if (curMatch) return p < ORD[curMatch[1]];
    // Last resort: a later segment already has points on the board.
    return f.home.slice(p).some((v) => v) || f.away.slice(p).some((v) => v);
  };

  // Missing points are not a shutout. Wait for both complete lines.
  const scores = {};
  const pending = [];
  function record(period, count) {
    const home = f.home.slice(0, count);
    const away = f.away.slice(0, count);
    if (![...home, ...away].every(Number.isFinite)) {
      pending.push(period);
      return;
    }
    const sum = (line) => line.reduce((a, b) => a + b, 0);
    scores[period] = { home: sum(home), away: sum(away) };
  }
  if (halves) {
    if (segmentDone(1)) record('q2', 1);

  } else {
    for (let p = 1; p <= 4; p++) {
      if (segmentDone(p) || (state === 'in' && overtime)) record(`q${p}`, p);
    }
  }
  if (state === 'post') {
    if (f.homeScore == null || f.awayScore == null) pending.push('final');
    else scores.final = { home: f.homeScore, away: f.awayScore };
  }

  // Some feeds send only a short code ("in", "post"); build a readable label instead.
  const codeOnly = /^(in|pre|post|live)$/i.test(f.status.trim());
  const periodLabel = f.period > (halves ? 2 : 4) ? 'OT' : f.period ? `${halves ? 'H' : 'Q'}${f.period}` : '';
  let detail = state === 'pre' ? '' : codeOnly ? (state === 'post' ? 'Final' : periodLabel) : f.status;
  if (state === 'in' && f.clock && !detail.includes(f.clock)) {
    // Some feeds put the period in the clock ("Q1 3:20") and in the status ("1st Qtr"); show it once.
    detail = /^(?:q[1-4]|h[12]|ot\d*)\b/i.test(f.clock.trim()) ? f.clock.trim() : `${detail} ${f.clock}`.trim();
  }
  if (state === 'in' && !detail) detail = f.period ? `${halves ? 'Half' : 'Q'}${f.period}` : 'Live';

  return {
    id: String(g.id),
    date: f.date,
    state,
    detail,
    period: f.period ?? f.home.reduce((p, v, i) => (v != null || f.away[i] != null ? i + 1 : p), 0),
    home: { ...team(league, g.home_team), score: f.homeScore },
    away: { ...team(league, g.visitor_team), score: f.awayScore },
    scores,
    pending,
    regulation: halves && (segmentDone(2) || overtime) && [...f.home, ...f.away].every(Number.isFinite)
      ? { home: f.home[0] + f.home[1], away: f.away[0] + f.away[1] } : null,
    segments: segs,
  };
}

const ymd = (d) => d.toISOString().slice(0, 10);
const DAY = 86400000;

// YYYY-MM-DD for an instant in a given IANA time zone.
export function localDate(when, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(when));
}

export function safeTz(tz) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'America/New_York';
  }
}

// Games a commissioner could still run a pool on: not finished, not postponed,
// and not started more than a few hours ago.
export function selectable(games, { day, tz, now = Date.now() }) {
  return games.filter((g) => {
    if (g.state === 'post' || g.state === 'off') return false;
    const start = new Date(g.date).getTime();
    if (g.state !== 'in' && Number.isFinite(start) && start < now - 4 * 3600 * 1000) return false;
    if (day) return Number.isFinite(start) ? localDate(start, tz) === day : true;
    return true;
  });
}

const cache = new Map();
async function fetchDates(league, dates) {
  const cacheKey = `${league}:${dates.join(',')}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < 2 * 60 * 1000) return hit.games;
  const raw = [];
  let cursor;
  for (let page = 0; page < 6; page++) {
    const params = [['per_page', '100'], ...dates.map((d) => ['dates[]', d])];
    if (cursor) params.push(['cursor', String(cursor)]);
    const data = await getJson(league, '/games', params);
    raw.push(...(data.data || []));
    cursor = data.meta?.next_cursor;
    if (!cursor) break;
  }
  const seen = new Set();
  const games = raw
    .map((g) => parseGame(league, g))
    .filter((g) => (seen.has(g.id) ? false : seen.add(g.id)))
    .map((g) => ({ id: g.id, date: g.date, state: g.state, detail: g.detail, home: g.home, away: g.away }));
  cache.set(cacheKey, { at: Date.now(), games });
  return games;
}

// day: a local YYYY-MM-DD in tz, or empty for "upcoming" (the next 7 days).
// The feed's own date filter may be UTC or local, so fetch a day on each side and filter by local start time.
export async function listGames(league, { day, tz } = {}) {
  tz = safeTz(tz || 'America/New_York');
  let dates;
  if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    const mid = new Date(`${day}T12:00:00Z`).getTime();
    dates = [ymd(new Date(mid - DAY)), day, ymd(new Date(mid + DAY))];
  } else {
    day = '';
    const span = league === 'ncaab' ? 2 : 8;
    const today = new Date(`${localDate(Date.now(), tz)}T12:00:00Z`).getTime();
    dates = Array.from({ length: span + 1 }, (_, i) => ymd(new Date(today + (i - 1) * DAY)));
  }
  const all = await fetchDates(league, dates);
  return selectable(all, { day, tz }).sort((a, b) => new Date(a.date) - new Date(b.date));
}

export async function fetchEvent(league, id) {
  const data = await getJson(league, `/games/${encodeURIComponent(id)}`);
  if (!data?.data) throw new Error('Game not found');
  return parseGame(league, data.data);
}

const rosters = new Map();

export async function nflRoster(ids) {
  const key = ids.join(',');
  const hit = rosters.get(key);
  if (hit && Date.now() - hit.time < 86400000) return hit.players;
  const players = [];
  let cursor;
  for (let page = 0; page < 4; page++) {
    const params = [['per_page', '100'], ...ids.map(id => ['team_ids[]', id])];
    if (cursor) params.push(['cursor', cursor]);
    const response = await getJson('nfl', '/players', params);
    for (const p of response.data || []) {
      const team = p.team?.abbreviation || '';
      const name = [p.first_name, p.last_name].filter(Boolean).join(' ');
      if (name) players.push({ name, team, position: p.position_abbreviation || p.position || '' });
    }
    cursor = response.meta?.next_cursor;
    if (!cursor) break;
  }
  rosters.set(key, { time: Date.now(), players });
  return players;
}
