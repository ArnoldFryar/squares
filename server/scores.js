// Live scores from the balldontlie API (https://www.balldontlie.io).
// Requires BALLDONTLIE_API_KEY. Requests are spaced to respect the plan's
// per-minute limit (BALLDONTLIE_RPM, default 5 for the free tier).

export const LEAGUES = {
  nfl: { label: 'NFL', base: 'https://api.balldontlie.io/nfl/v1' },
  nba: { label: 'NBA', base: 'https://api.balldontlie.io/v1' },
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

// ---- request pacing ----
const rpm = Math.max(1, Number(process.env.BALLDONTLIE_RPM || 5));
const gapMs = Math.ceil(60000 / rpm) + 250;
let nextSlot = 0;
let chain = Promise.resolve();

function paced(fn) {
  const run = chain.then(async () => {
    const wait = nextSlot - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    nextSlot = Date.now() + gapMs;
    return fn();
  });
  chain = run.catch(() => {});
  return run;
}

async function getJson(league, path, params = []) {
  const key = process.env.BALLDONTLIE_API_KEY;
  if (!key) throw new Error('Live scores are not set up (BALLDONTLIE_API_KEY is missing)');
  const lg = LEAGUES[league];
  if (!lg) throw new Error('Unknown league');
  const qs = new URLSearchParams(params).toString();
  return paced(async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`${lg.base}${path}${qs ? `?${qs}` : ''}`, { signal: ctrl.signal, headers: { Authorization: key } });
      if (res.status === 401) throw new Error('Live scores key was rejected');
      if (res.status === 429) throw new Error('Live scores rate limit hit, retrying shortly');
      if (!res.ok) throw new Error(`Live scores error ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  });
}

// ---- normalization ----
function team(league, t) {
  const abbr = t?.abbreviation || 'TBD';
  return { name: t?.full_name || t?.name || 'TBD', abbr, color: COLORS[league][abbr] || null };
}

const n = (v) => (v == null || v === '' ? null : Number(v));

export function parseGame(league, g) {
  const isNba = league === 'nba';
  const hq = [1, 2, 3, 4].map((i) => n(isNba ? g[`home_q${i}`] : g[`home_team_q${i}`]));
  const vq = [1, 2, 3, 4].map((i) => n(isNba ? g[`visitor_q${i}`] : g[`visitor_team_q${i}`]));
  const statusText = String(g.status || '');
  let state = 'pre';
  if (g.status_state === 'in_progress' || g.status_state === 'delayed' || g.status_state === 'suspended') state = 'in';
  else if (g.status_state === 'final') state = 'post';
  else if (!g.status_state && /final/i.test(statusText)) state = 'post';

  const period = isNba ? Number(g.period || 0) : hq.reduce((p, v, i) => (v != null || vq[i] != null ? i + 1 : p), 0);
  const ORD = { '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, ot: 5 };
  const endMatch = statusText.toLowerCase().match(/end (?:of )?(?:the )?(1st|2nd|3rd|4th)/);
  const curMatch = statusText.toLowerCase().match(/\b(1st|2nd|3rd|4th|ot)\b/);
  const quarterDone = (p) => {
    if (state === 'post') return true;
    if (state !== 'in') return false;
    if (/half/i.test(statusText)) return p <= 2;
    if (endMatch) return p <= ORD[endMatch[1]];
    if (isNba && period > 0) return period > p;
    if (curMatch) return p < ORD[curMatch[1]];
    return (hq[p] != null || vq[p] != null) && (hq[p] || 0) + (vq[p] || 0) > 0; // fallback: next quarter has points
  };
  const cum = (arr, p) => arr.slice(0, p).reduce((a, b) => a + (b || 0), 0);
  const scores = {};
  [1, 2, 3].forEach((p) => {
    if (quarterDone(p) && hq.slice(0, p).every((v) => v != null) && vq.slice(0, p).every((v) => v != null)) {
      scores[`q${p}`] = { home: cum(hq, p), away: cum(vq, p) };
    }
  });
  const homeScore = Number(g.home_team_score || 0);
  const awayScore = Number(g.visitor_team_score || 0);
  if (state === 'post') scores.final = { home: homeScore, away: awayScore };

  let detail = statusText;
  if (state === 'in' && isNba && g.time) detail = `${statusText} ${g.time}`.trim();
  if (state === 'pre') detail = '';
  return {
    id: String(g.id),
    date: isNba ? g.datetime || g.date : g.date,
    state,
    detail,
    period,
    home: { ...team(league, g.home_team), score: homeScore },
    away: { ...team(league, g.visitor_team), score: awayScore },
    scores,
  };
}

const ymd = (d) => d.toISOString().slice(0, 10);

const cache = new Map();
export async function listGames(league, dateStr) {
  const start = dateStr ? new Date(`${dateStr.slice(0, 4)}-${dateStr.slice(4, 6)}-${dateStr.slice(6, 8)}T12:00:00Z`) : new Date();
  const days = dateStr ? 1 : 8;
  const dates = Array.from({ length: days }, (_, i) => ymd(new Date(start.getTime() + i * 86400000)));
  const cacheKey = `${league}:${dates[0]}:${days}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.games;
  const params = [['per_page', '100'], ...dates.map((d) => ['dates[]', d])];
  const data = await getJson(league, '/games', params);
  const games = (data.data || [])
    .map((g) => parseGame(league, g))
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((g) => ({ id: g.id, date: g.date, state: g.state, detail: g.detail, home: g.home, away: g.away }));
  cache.set(cacheKey, { at: Date.now(), games });
  return games;
}

export async function fetchEvent(league, id) {
  const data = await getJson(league, `/games/${encodeURIComponent(id)}`);
  if (!data?.data) throw new Error('Game not found');
  return parseGame(league, data.data);
}
