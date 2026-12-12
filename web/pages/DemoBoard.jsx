import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Board, DrawTimestamp, DrawVerification, Footer, Legend, Matchup, Results, StatusPill } from '../components.jsx';
import { money } from '../lib.js';
import { PERIOD_LABELS, STANDARD_PAYOUTS } from '../../shared/scoring.js';
import { TopBar } from './Home.jsx';
import { TvBoardView } from './TvBoard.jsx';

const PRICE = 500;
const SAMPLE_SQUARES = [
  { idx: 7, name: 'Jordan', paid: true },
  { idx: 21, name: 'Casey', paid: true },
  { idx: 35, name: 'Taylor', paid: false },
  { idx: 45, name: 'Alex', paid: true },
  { idx: 68, name: 'Jamie', paid: false },
  { idx: 81, name: 'Morgan', paid: true },
];
const SAMPLE_SEED = 'd39ea9fd56ab4fb3d91b20c8408ab74fef7387e67b07a1822f5106336b3ea3401';
const SAMPLE_ROWS = [4, 9, 1, 5, 7, 6, 2, 0, 8, 3];
const SAMPLE_COLUMNS = [8, 9, 1, 2, 5, 3, 6, 0, 7, 4];
const SAMPLE_SCORE = { home: 7, away: 3, state: 'in', detail: 'Example score · End of Q1' };
const VIEWS = { guest: 'Guest board', commissioner: 'Commissioner', tv: 'TV mode' };

function example(squares, drawnAt) {
  const pot = squares.length * PRICE;
  const collected = squares.filter(({ paid }) => paid).length * PRICE;
  return {
    pool: {
      name: 'Game day demo',
      home: { name: 'Detroit', abbr: 'DET', color: '#0076b6' },
      away: { name: 'Chicago', abbr: 'CHI', color: '#b34b12' },
      priceCents: PRICE,
      status: drawnAt ? 'locked' : 'open',
      drawnAt,
      drawSeed: drawnAt ? SAMPLE_SEED : null,
      rowDigits: drawnAt ? SAMPLE_ROWS : null,
      colDigits: drawnAt ? SAMPLE_COLUMNS : null,
      game: drawnAt ? SAMPLE_SCORE : null,
    },
    squares,
    summary: {
      claimed: squares.length,
      pot,
      collected,
      results: Object.entries(STANDARD_PAYOUTS).map(([period, pct]) => {
        const completed = period === 'q1' && !!drawnAt;
        return {
          period,
          label: PERIOD_LABELS[period],
          pct,
          amount: Math.round((pot * pct) / 100),
          score: completed ? SAMPLE_SCORE : null,
          winner: completed ? { idx: 45, name: 'Alex' } : null,
        };
      }),
    },
  };
}

export default function DemoBoard({ config }) {
  const [params] = useSearchParams();
  const view = Object.hasOwn(VIEWS, params.get('view')) ? params.get('view') : 'guest';
  const [squares, setSquares] = useState(SAMPLE_SQUARES);
  const [selected, pick] = useState(null);
  const [mySquare, setMySquare] = useState(null);
  const [drawnAt, setDrawnAt] = useState(null);
  const data = example(squares, drawnAt);
  const { pool, summary } = data;
  const createTo = config.user ? '/admin/new' : '/signup';

  const reset = () => {
    setSquares(SAMPLE_SQUARES);
    pick(null);
    setMySquare(null);
    setDrawnAt(null);
  };
  const claim = () => {
    setSquares((current) => [...current, { idx: selected, name: 'Demo Guest', paid: false }]);
    setMySquare(selected);
    pick(null);
  };
  const draw = () => {
    pick(null);
    setDrawnAt(new Date().toISOString());
  };

  return (
    <>
      <TopBar right={<Link className="btn primary sm" to={createTo}>Create a board</Link>} />
      <div className="wrap stack">
        <div className="spread">
          <div>
            <h1>Try a demo board</h1>
            <p className="small muted" style={{ margin: 0 }}>Sample names and amounts. Your changes stay on this page. <Link to="/showcase">Watch a full game play out</Link></p>
          </div>
          <button className="btn ghost sm" onClick={reset}>Reset demo</button>
        </div>
        <div className="row small">
          Try another game
          <Link to="/demo/margin">Point differential</Link>
          <Link to="/demo/mvp">MVP draw</Link>
          <Link to="/demo/props">Prop sheet</Link>
        </div>
        <nav className="tabs demo-tabs" aria-label="Demo views">
          {Object.entries(VIEWS).map(([value, label]) => (
            <Link key={value} to={value === 'guest' ? '/demo' : `/demo?view=${value}`} className={`tab${view === value ? ' active' : ''}`} aria-current={view === value ? 'page' : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        {view === 'guest' && (
          <>
            <div className="card stack">
              <div className="spread"><h2>{pool.name}</h2><StatusPill status={pool.status} /></div>
              <Matchup pool={pool} />
            </div>
            <div className="card stack">
              <div className="spread">
                <div>
                  <h2>The board</h2>
                  <div className="small muted" aria-live="polite">
                    {mySquare !== null ? `You claimed square ${mySquare} as Demo Guest.` : drawnAt ? 'Sample numbers are drawn.' : 'Pick any open square to try a guest claim.'}
                  </div>
                </div>
                {selected !== null && !drawnAt && <button className="btn primary" onClick={claim}>Claim sample square</button>}
              </div>
              <Board
                data={data}
                mode={!drawnAt && mySquare === null ? 'player' : 'view'}
                selected={selected === null ? undefined : new Set([selected])}
                mine={mySquare === null ? undefined : new Set([mySquare])}
                onCell={(idx, square) => { if (!square) pick(idx === selected ? null : idx); }}
                keyboard
              />
              <DrawTimestamp drawnAt={pool.drawnAt} />
              <Legend player />
            </div>
          </>
        )}
        {view === 'commissioner' && (
          <>
            <div className="stats">
              {[
                ['Claimed', `${summary.claimed}/100`],
                ['Pot', money(summary.pot)],
                ['Collected', money(summary.collected)],
                ['Outstanding', money(summary.pot - summary.collected)],
              ].map(([label, value]) => (
                <div className={`stat${label === 'Claimed' ? '' : ' money'}`} key={label}><div className="k">{label}</div><div className="v num">{value}</div></div>
              ))}
            </div>
            <div className="card stack">
              <h2>Players</h2>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Player</th><th className="money">Owes</th><th className="money">Status</th><th className="money" /></tr></thead>
                  <tbody>
                    {squares.map(({ idx, name, paid }) => (
                      <tr key={idx}>
                        <td>{name}</td>
                        <td className="num money">{paid ? '—' : money(PRICE)}</td>
                        <td className="money"><span className={`pill ${paid ? 'green' : 'red'}`}>{paid ? 'Paid' : 'Unpaid'}</span></td>
                        <td className="money">
                          <button className="btn sm" onClick={() => setSquares((current) => current.map((sq) => sq.idx === idx ? { ...sq, paid: !paid } : sq))}>
                            {paid ? 'Mark unpaid' : 'Mark paid'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
        {view !== 'tv' && (
          <>
            <div className="card stack">
              <div className="spread">
                <h2><span className="money">Payouts</span><span className="record-only">Winners</span></h2>
                {!drawnAt && <button className="btn gold" onClick={draw}>Draw sample numbers</button>}
              </div>
              <Results summary={summary} />
            </div>
            <DrawVerification pool={pool} />
          </>
        )}
      </div>
      {view === 'tv' && <TvBoardView data={data} qrSrc="/api/demo/qr.svg" boardUrl={`${window.location.origin}/demo`} demo />}
      <Footer />
    </>
  );
}
