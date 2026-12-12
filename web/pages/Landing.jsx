import { useState } from 'react';
import { Link } from 'react-router-dom';
import { money } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Footer } from '../components.jsx';

const GAMES = [
  { name: 'Classic Squares', icon: '🏈', demo: '/demo', summary: 'Match the last digit of each team’s score.', guide: '/how-to-play-football-squares.html' },
  { name: 'Point Differential', icon: '📊', demo: '/demo/margin', summary: 'Draw a team and a winning margin.', guide: '/point-differential-football-pool.html' },
  { name: 'MVP Draw', icon: '🏆', demo: '/demo/mvp', summary: 'Draw a player and root for them to win MVP.', guide: '/super-bowl-mvp-pool.html' },
  { name: 'Prop Sheet', icon: '📝', demo: '/demo/props', summary: 'Make game predictions and earn points.', guide: '/super-bowl-prop-sheet.html' },
];

const FEATURES = [
  ['📲', 'No app for players', 'Share one link or a QR code. Players tap their squares and type a name. That\'s it.'],
  ['💵', 'Track who paid', 'Mark squares paid as money comes in. See the pot, what\'s collected and who still owes.'],
  ['🎲', 'Verifiable number draw', 'Guests can see the draw time and verify both number orders with one tap.'],
  ['📡', 'Live scoring', 'Pick an NFL, NBA or college game and winners fill in from live scores.'],
  ['📺', 'TV mode', 'Put the board on the big screen at the party, with a QR code for late joiners.'],
  ['🧾', 'Full activity log', 'Every claim, payment, draw and score is recorded with a timestamp.'],
];

const STEPS = [
  ['Create a board', 'Choose a matchup and a game, then set your entry price and payouts.'],
  ['Share one link', 'Send the link to your group chat or share one QR code for every game at your party.'],
  ['Follow the results', 'Live scores update the boards. You confirm the MVP and grade any custom questions.'],
];

// A small live-looking board for the hero, drawn in CSS so it stays sharp and loads instantly.
const HERO_NAMES = [
  ['Mike', 'Jess', '', 'Tony', 'Dana'],
  ['', 'Ray', 'Jess', 'Kelly', 'Sam'],
  ['Nina', 'You', 'Lena', 'Jess', ''],
  ['Priya', '', 'Ava', 'Mike', 'Jess'],
  ['', 'Tony', 'Dana', '', 'Ray'],
];
const HERO_GAMES = {
  football: {
    label: 'Football', period: 'End of Q3', away: ['Chicago', 14], home: ['Detroit', 17],
    cols: [7, 3, 0, 4, 1], rows: [4, 8, 7, 1, 0], win: [2, 3], winner: 'Jess', periodShort: 'Q3',
  },
  basketball: {
    label: 'Basketball', period: 'Halftime', away: ['Boston', 58], home: ['Miami', 51],
    cols: [2, 8, 5, 0, 6], rows: [3, 1, 9, 4, 7], win: [1, 1], winner: 'Ray', periodShort: 'Halftime',
  },
};

function HeroBoard() {
  const [sport, setSport] = useState('football');
  const g = HERO_GAMES[sport];
  const awayDigit = g.away[1] % 10;
  const homeDigit = g.home[1] % 10;
  return (
    <div className="hero-board-wrap">
      <div className="seg" role="tablist" aria-label="Example board">
        {Object.entries(HERO_GAMES).map(([key, v]) => (
          <button key={key} type="button" role="tab" aria-selected={sport === key} className={sport === key ? 'active' : ''} onClick={() => setSport(key)}>{v.label}</button>
        ))}
      </div>
    <figure className="hero-board" role="img" aria-label={`A GotSquares ${g.label.toLowerCase()} board on a phone, with live scores and the winning square highlighted`}>
      <div className="hb-head">
        <span className="pill red"><span className="dot-live" />Live</span>
        <span className="small muted">{g.period}</span>
      </div>
      <div className="hb-score">
        <span><b>{g.away[0]}</b> <span className="num">{g.away[1]}</span></span>
        <span className="dim">@</span>
        <span><span className="num">{g.home[1]}</span> <b>{g.home[0]}</b></span>
      </div>
      <div className="hb-grid">
        <div className="hb-corner" />
        {g.cols.map((d) => <div key={`c${d}`} className={`hb-digit${d === awayDigit ? ' hit' : ''}`}>{d}</div>)}
        {g.rows.map((rd, r) => (
          <div key={`r${rd}`} className="hb-row">
            <div className={`hb-digit${rd === homeDigit ? ' hit' : ''}`}>{rd}</div>
            {HERO_NAMES[r].map((n, c) => {
              const win = r === g.win[0] && c === g.win[1];
              const you = n === 'You';
              return <div key={c} className={`hb-cell${n ? '' : ' open'}${win ? ' win' : ''}${you ? ' you' : ''}`}>{n}</div>;
            })}
          </div>
        ))}
      </div>
      <div className="hb-foot">
        <span className="small muted">{g.periodShort} winner</span>
        <b style={{ color: 'var(--gold)' }}>{g.winner} · {g.away[0]} {awayDigit}, {g.home[0]} {homeDigit}</b>
      </div>
    </figure>
      <img className="hero-squarey" src="/squarey.png" alt="" width="257" height="260" />
    </div>
  );
}

export default function Landing({ config }) {
  const b = config?.billing || {};
  return (
    <>
      <div className="turf-bg" aria-hidden="true" />
      <TopBar
        right={
          <>
            <Link className="btn ghost sm" to="/login">Log in</Link>
            <Link className="btn primary sm" to="/signup">Get started</Link>
          </>
        }
      />
      <div className="wrap stack" style={{ gap: 28 }}>
        <section className="hero">
          <div className="hero-intro">
            <h1 className="hero-title">Four games. One link. <span>Game day handled.</span></h1>
            <p className="hero-sub">Host football or basketball pools. Friends play from their phones without an account.</p>
            <nav className="hero-games" aria-labelledby="choose-game">
              <h2 id="choose-game">Choose Your Game</h2>
              {GAMES.map(({ name, icon, demo, summary }) => (
                <Link key={demo} className="hero-game" to={demo}>
                  <span className="spread">
                    <span className="hero-game-icon" aria-hidden="true">{icon}</span>
                    <span className="hero-game-action">Try demo <span aria-hidden="true">→</span></span>
                  </span>
                  <strong>{name}</strong>
                  <span className="small">{summary}</span>
                </Link>
              ))}
            </nav>
            <Link className="btn primary" to="/signup">Create your first board free</Link>
          </div>
          <div className="hero-preview">
            <HeroBoard />
            <Link className="small showcase-link" to="/showcase">▶ Watch a full game play out</Link>
          </div>
        </section>

        <nav className="game-guides small" aria-label="Rules and printables">
          <strong>Rules and printables</strong>
          {GAMES.map(({ name, guide }) => <a key={guide} href={guide}>{name}</a>)}
          <a href="/football-squares-printable.html">Free squares templates</a>
        </nav>

        <section className="steps" aria-labelledby="how-it-works">
          <h2 id="how-it-works" className="section-title">How it works</h2>
          <ol className="steps-list">
            {STEPS.map(([title, body], i) => (
              <li key={title} className="card">
                <span className="step-num">{i + 1}</span>
                <h3 style={{ margin: '10px 0 6px' }}>{title}</h3>
                <div className="small muted">{body}</div>
              </li>
            ))}
          </ol>
        </section>

        <section className="features">
          {FEATURES.map(([icon, title, body]) => (
            <div key={title} className="card">
              <div style={{ fontSize: 24 }}>{icon}</div>
              <h3 style={{ margin: '8px 0 6px' }}>{title}</h3>
              <div className="small muted">{body}</div>
            </div>
          ))}
        </section>

        <section className="card pricing">
          <div>
            <div className="tiny muted" style={{ fontWeight: 800, letterSpacing: '0.08em' }}>PRICING</div>
            <h2 style={{ fontSize: 24, margin: '6px 0' }}>
              {b.enabled ? (
                <>{b.freeBoards ? `First ${b.freeBoards === 1 ? 'board' : `${b.freeBoards} boards`} free, then ` : ''}{money(b.priceCents)} per board</>
              ) : (
                'Free'
              )}
            </h2>
            <div className="muted small">
              One price per board, no subscription. Players always play free. The app never touches the pot: you collect and pay out however you normally do.
            </div>
          </div>
          <Link className="btn primary" to="/signup">Get started</Link>
        </section>

        <p className="tiny dim" style={{ textAlign: 'center', margin: 0 }}>
          Squares pools with money involved are regulated differently in each state. Commissioners are responsible for following local rules.
        </p>
      </div>
      <Footer />
    </>
  );
}
