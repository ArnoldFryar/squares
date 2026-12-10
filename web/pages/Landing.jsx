import { Link } from 'react-router-dom';
import { money } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Footer } from '../components.jsx';

const FEATURES = [
  ['📲', 'No app for players', 'Share one link or a QR code. Players tap their squares and type a name. That\'s it.'],
  ['💵', 'Track who paid', 'Mark squares paid as money comes in. See the pot, what\'s collected and who still owes.'],
  ['🎲', 'Verifiable number draw', 'Guests can see when the numbers were drawn and use the published seed to check the order.'],
  ['📡', 'Live scoring', 'Pick an NFL, NBA or college game and winners fill in from live scores.'],
  ['📺', 'TV mode', 'Put the board on the big screen at the party, with a QR code for late joiners.'],
  ['🧾', 'Full activity log', 'Every claim, payment, draw and score is recorded with a timestamp.'],
];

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
          <span className="pill green">Got squares?</span>
          <h1 className="hero-title">Run your NFL or NBA squares pool in one place.</h1>
          <p className="hero-sub muted">
            Share one link, mark squares paid and see what each winner is owed. Guests can verify the number draw, and live scores update the board. You handle entry fees and payouts offline.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <Link className="btn primary" to="/signup">Create your first board free</Link>
            <Link className="btn" to="/demo">Try a demo board</Link>
          </div>
          <p className="small muted">Prefer paper? <a href="/football-squares-printable.html">Free printable templates</a> (100, 50 and 25 squares, basketball, numbers drawn) · <a href="/how-to-play-football-squares.html">How to play squares</a></p>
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
