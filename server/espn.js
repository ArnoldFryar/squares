// Live scores from ESPN's public scoreboard API (no key required).
export const LEAGUES = {
  nfl: { path: 'football/nfl', label: 'NFL' },
  ncaaf: { path: 'football/college-football', label: 'College Football' },
  nba: { path: 'basketball/nba', label: 'NBA' },
};

const BASE = 'https://site.api.espn.com/apis/site/v2/sports';

async function getJson(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'squares-manager/1.0' } });
    if (!res.ok) throw new Error(`ESPN ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function team(c) {
  const t = c?.team || {};
  return {
    name: t.displayName || t.name || 'TBD',
    abbr: t.abbreviation || (t.name || 'TBD').slice(0, 3).toUpperCase(),
    color: t.color ? `#${t.color}` : null,
    logo: t.logo || t.logos?.[0]?.href || null,
  };
}

function lineValue(l) {
  const v = l?.value ?? l?.displayValue;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function parseCompetition(comp) {
  const home = comp.competitors.find((c) => c.homeAway === 'home');
  const away = comp.competitors.find((c) => c.homeAway === 'away');
  const st = comp.status || {};
  const state = st.type?.state || 'pre';
  const statusName = st.type?.name || '';
  const period = Number(st.period || 0);
  const homeLines = (home?.linescores || []).map(lineValue);
  const awayLines = (away?.linescores || []).map(lineValue);
  const cum = (lines, n) => lines.slice(0, n).reduce((a, b) => a + b, 0);
  const periodDone = (p) =>
    state === 'post' || period > p || (period === p && /END_PERIOD|HALFTIME/.test(statusName));
  const scores = {};
  [1, 2, 3].forEach((p) => {
    if (periodDone(p) && homeLines.length >= p && awayLines.length >= p) {
      scores[`q${p}`] = { home: cum(homeLines, p), away: cum(awayLines, p) };
    }
  });
  if (state === 'post') scores.final = { home: Number(home?.score || 0), away: Number(away?.score || 0) };
  return {
    state,
    detail: st.type?.shortDetail || st.type?.detail || '',
    period,
    clock: st.displayClock || '',
    home: { ...team(home), score: Number(home?.score || 0) },
    away: { ...team(away), score: Number(away?.score || 0) },
    scores,
  };
}

export async function listGames(league, dates) {
  const lg = LEAGUES[league];
  if (!lg) throw new Error('Unknown league');
  const params = new URLSearchParams();
  if (dates) params.set('dates', dates);
  if (league === 'ncaaf') params.set('groups', '80');
  const data = await getJson(`${BASE}/${lg.path}/scoreboard?${params}`);
  return (data.events || []).map((e) => {
    const comp = e.competitions?.[0];
    const parsed = parseCompetition(comp);
    return {
      id: e.id,
      name: e.name,
      shortName: e.shortName,
      date: e.date,
      state: parsed.state,
      detail: parsed.detail,
      home: parsed.home,
      away: parsed.away,
    };
  });
}

export async function fetchEvent(league, eventId) {
  const lg = LEAGUES[league];
  if (!lg) throw new Error('Unknown league');
  const data = await getJson(`${BASE}/${lg.path}/summary?event=${encodeURIComponent(eventId)}`);
  const comp = data.header?.competitions?.[0];
  if (!comp) throw new Error('Event not found');
  return parseCompetition(comp);
}
