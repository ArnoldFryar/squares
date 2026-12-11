import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Board, Footer, Legend, Matchup, Results, StatusPill } from '../components.jsx';
import { PERIOD_LABELS, STANDARD_PAYOUTS } from '../../shared/scoring.js';
import { TopBar } from './Home.jsx';

// A full board that replays a finished game on a loop-free timeline, for screen recordings and
// screenshots. Money is always hidden here. /showcase uses made-up teams; /showcase?teams=real
// uses the Dec 10, 2026 Pacers @ Wizards game the numbers and scores come from.
// ?speed=2 plays twice as fast; ?start=3 waits 3 seconds before tip-off (default 1.5); ?film=1 is for
// frame-by-frame recording scripts.

const COLS = [1, 4, 0, 8, 6, 3, 5, 2, 9, 7]; // away team, across the top
const ROWS = [6, 0, 7, 3, 5, 2, 4, 9, 8, 1]; // home team, down the side
const TEAMS = {
  made_up: {
    away: { name: 'Bay City Hawks', abbr: 'BAY', color: '#0e7490' },
    home: { name: 'Capital Kings', abbr: 'CAP', color: '#7c3aed' },
  },
  real: {
    away: { name: 'Indiana Pacers', abbr: 'IND', color: '#002d62' },
    home: { name: 'Washington Wizards', abbr: 'WAS', color: '#002b5c' },
  },
};

// Score at the end of each quarter, and when the replay reaches it (seconds after tip-off at 1x).
const STOPS = [
  { at: 0, away: 0, home: 0 },
  { at: 4.5, away: 28, home: 22, period: 'q1' },
  { at: 9, away: 54, home: 54, period: 'q2' },
  { at: 13.5, away: 80, home: 78, period: 'q3' },
  { at: 18, away: 105, home: 106, period: 'final' },
];

// Four letters or fewer, so every name reads in full in a phone-sized cell.
const PLAYERS = ['Mia', 'Dre', 'Tash', 'Ben', 'Jess', 'Max', 'Nina', 'Rob', 'Kat', 'Ray', 'Zoe', 'Lou', 'Bri', 'Gabe', 'Dana', 'Tony', 'Amy', 'Sam', 'Leo', 'Cam', 'Moe', 'Pat', 'Jay', 'Ava', 'Eli'];
// Every square is taken: 25 players with four squares each, spread so nobody's squares bunch up.
const SQUARES = Array.from({ length: 100 }, (_, idx) => ({ idx, name: PLAYERS[(idx * 7 + Math.floor(idx / 10) * 3) % PLAYERS.length], paid: true }));

function gameAt(t) {
  if (t <= 0) return { away: 0, home: 0, state: 'pre', detail: 'Tip-off soon' };
  const last = STOPS[STOPS.length - 1];
  if (t >= last.at) return { away: last.away, home: last.home, state: 'post', detail: 'Final' };
  const i = STOPS.findIndex((s) => s.at > t) - 1;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  const f = (t - a.at) / (b.at - a.at);
  const quarter = i + 1;
  const left = 12 * (1 - f);
  const clock = `${Math.floor(left)}:${String(Math.floor((left % 1) * 60)).padStart(2, '0')}`;
  return {
    away: Math.round(a.away + (b.away - a.away) * f),
    home: Math.round(a.home + (b.home - a.home) * f),
    state: 'in',
    detail: `Q${quarter} ${clock}`,
  };
}

function snapshot(t, teams) {
  const game = gameAt(t);
  const results = Object.entries(STANDARD_PAYOUTS).map(([period, pct]) => {
    const stop = STOPS.find((s) => s.period === period);
    const done = t >= stop.at;
    const idx = ROWS.indexOf(stop.home % 10) * 10 + COLS.indexOf(stop.away % 10);
    return {
      period,
      label: PERIOD_LABELS[period],
      pct,
      amount: 0,
      score: done ? { away: stop.away, home: stop.home } : null,
      winner: done ? { idx, name: SQUARES[idx].name } : null,
    };
  });
  return {
    pool: {
      name: `${teams.away.abbr} @ ${teams.home.abbr} Squares`,
      ...teams,
      priceCents: 0,
      status: game.state === 'post' ? 'final' : game.state === 'in' ? 'live' : 'locked',
      drawnAt: '2026-12-11T00:12:37.000Z',
      rowDigits: ROWS,
      colDigits: COLS,
      game,
    },
    squares: SQUARES,
    summary: { claimed: 100, pot: 0, collected: 0, results },
  };
}

export default function Showcase() {
  const [params] = useSearchParams();
  const teams = params.get('teams') === 'real' ? TEAMS.real : TEAMS.made_up;
  const speed = Math.min(Math.max(Number(params.get('speed')) || 1, 0.25), 8);
  const startDelay = Math.max(Number(params.get('start') ?? 1.5) || 0, 0);
  const [t, setT] = useState(-startDelay);
  const [run, setRun] = useState(0);
  const frame = useRef(0);

  // Recording mode stays on for this page: no prices, pot or paid markers.
  useEffect(() => {
    const root = document.documentElement;
    const had = root.classList.contains('record-mode');
    root.classList.add('record-mode');
    return () => { if (!had) root.classList.remove('record-mode'); };
  }, []);

  // ?film=1 holds the clock still and lets a recording script set it, one frame at a time.
  const film = params.get('film') === '1';
  useEffect(() => {
    if (!film) return undefined;
    window.__showcaseSeek = (seconds) => setT(seconds);
    return () => { delete window.__showcaseSeek; };
  }, [film]);

  useEffect(() => {
    if (film) return undefined;
    let begin = null;
    const end = STOPS[STOPS.length - 1].at;
    const tick = (now) => {
      if (begin === null) begin = now;
      const next = ((now - begin) / 1000) * speed - startDelay;
      setT(next);
      if (next < end) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [run, speed, startDelay, film]);

  const data = snapshot(t, teams);
  const { pool, summary } = data;
  const feed = summary.results.filter((r) => r.winner).reverse();

  return (
    <>
      <TopBar right={<Link className="btn primary sm" to="/signup">Create a board</Link>} />
      <div className="wrap stack showcase">
        <div className="card stack">
          <div className="spread"><h2>{pool.name}</h2><StatusPill status={pool.status} /></div>
          <Matchup pool={pool} />
        </div>
        <div className="card stack">
          <div className="spread">
            <h2>The board</h2>
            <span className="small muted">100/100 squares claimed</span>
          </div>
          <Board data={data} mode="view" />
          <Legend />
        </div>
        <div className="card stack">
          <h2>Winners</h2>
          <Results summary={summary} />
        </div>
        <div className="card stack">
          <div className="spread">
            <h2>Live feed</h2>
            <span className="small muted">No one touched the board</span>
          </div>
          {feed.length ? (
            <ul className="showcase-feed">
              {feed.map((r) => (
                <li key={r.period}>
                  <b>{r.label}</b> · {r.score.away}–{r.score.home} · <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{r.winner.name}</span> hits square {r.winner.idx}
                </li>
              ))}
            </ul>
          ) : (
            <div className="small muted">Scores fill in here as the game plays.</div>
          )}
        </div>
        {pool.status === 'final' && (
          <button className="btn ghost sm" style={{ justifySelf: 'center' }} onClick={() => { setT(-startDelay); setRun((n) => n + 1); }}>Replay</button>
        )}
      </div>
      <Footer />
    </>
  );
}
