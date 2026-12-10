import { Link } from 'react-router-dom';
import { money } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Footer } from '../components.jsx';

const FEATURES = [
  ['📲', 'No app for players', 'Share one link or a QR code. Players tap their squares and type a name. That\'s it.'],
  ['💵', 'Track who paid', 'Mark squares paid as money comes in. See the pot, what\'s collected and who still owes.'],
  ['🎲', 'Fair, provable draw', 'Numbers come from a random seed everyone can see, so nobody can say it was rigged.'],
  ['📡', 'Live scoring', 'Pick an NFL or NBA game and winners fill in automatically every quarter.'],
  ['📺', 'TV mode', 'Put the board on the big screen at the party, with a QR code for late joiners.'],
  ['🧾', 'Full activity log', 'Every claim, payment, draw and score is recorded with a timestamp.'],
];

export default function Landing({ config }) {
  const b = config?.billing || {};
  return (
    <>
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
          <span className="pill green">Got squares?</span>
          <h1 className="hero-title">Run your football squares<br />board online.</h1>
          <p className="hero-sub muted">
            Create a board, share a link and let everyone grab their squares. Live scores pick the winners. You keep handling the money your way.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <Link className="btn primary" to="/signup">Create a free board</Link>
            <Link className="btn" to="/login">Log in</Link>
          </div>
          <p className="small muted"><a href="/football-squares-printable.html">Download a free printable football squares grid</a></p>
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
