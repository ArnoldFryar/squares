import { Slots } from './Games.jsx';
import { verifyDraw } from './verifyDraw.js';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtTime, money, PERIOD_SHORT, STATUS_META } from './lib.js';

export const CONTACT_EMAIL = 'myopscopilot@outlook.com';
export const COMPANY = 'OpsCopilot Technologies';

export function Footer() {
  return (
    <footer className="site-footer no-print">
      <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
        <Link to="/terms">Terms</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/refunds">Refunds</Link>
        <a href="/football-squares-printable.html">Printable templates</a>
        <a href="/how-to-play-football-squares.html">How to play</a>
        <a href={`mailto:${CONTACT_EMAIL}?subject=GotSquares%20help`}>Contact</a>
      </div>
      <div className="tiny dim" style={{ marginTop: 8 }}>
        © {new Date().getFullYear()} {COMPANY} · GotSquares never handles pool money.
      </div>
    </footer>
  );
}

// Players who enjoy a board are the best leads for new commissioners. A plain link (not a router Link)
// so the server sees the utm tags and credits the signup to the board.
export const RUN_OWN_URL = '/?utm_source=gotsquares&utm_medium=board&utm_campaign=run_your_own';

export function RunYourOwn({ final = false }) {
  return (
    <div className="card run-own no-print">
      <div>
        <h3>{final ? 'Had fun? Run the next one.' : 'Want a board like this for your group?'}</h3>
        <div className="small muted">Set one up in two minutes and share one link. Your first board is free.</div>
      </div>
      <a className="btn primary" href={RUN_OWN_URL}>Run your own board</a>
    </div>
  );
}

// "Washington Wizards" -> "Wizards" on narrow screens, where long city names get cut off.
export function shortTeamName(name) {
  const words = String(name || '').trim().split(/\s+/);
  return words.length > 1 && name.length > 12 ? words[words.length - 1] : name;
}

function TeamName({ name }) {
  const short = shortTeamName(name);
  if (short === name) return <div className="team-name">{name}</div>;
  return (
    <div className="team-name" title={name}>
      <span className="full-name">{name}</span>
      <span className="short-name">{short}</span>
    </div>
  );
}

export const teamColor = (t, fallback) => (t?.color && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : fallback);

export function Spinner() {
  return (
    <div className="loading">
      <div className="spinner" />
    </div>
  );
}

export function StatusPill({ status }) {
  const m = STATUS_META[status] || STATUS_META.open;
  return (
    <span className={`pill ${m.tone}`}>
      {status === 'live' && <span className="dot-live" />}
      {m.label}
    </span>
  );
}

export function Modal({ onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="modal" role="dialog" aria-modal="true">
        {children}
      </div>
    </div>
  );
}

export function Toast({ text, onDone }) {
  useEffect(() => {
    if (!text) return undefined;
    const t = setTimeout(onDone, 2600);
    return () => clearTimeout(t);
  }, [text, onDone]);
  return text ? <div className="toast">{text}</div> : null;
}

export function Matchup({ pool, compact }) {
  const g = pool.game;
  const showScore = g && g.state !== 'pre';
  const homeC = teamColor(pool.home, '#1d4ed8');
  const awayC = teamColor(pool.away, '#b91c1c');
  return (
    <div className="matchup">
      <div className="team">
        <div className="team-badge" style={{ background: awayC }}>{pool.away.abbr}</div>
        <div style={{ minWidth: 0 }}>
          <TeamName name={pool.away.name} />
          <div className="tiny muted team-hint">Away{(!pool.gameType || pool.gameType === 'squares') && ' · across the top'}</div>
        </div>
      </div>
      <div className="vs">
        {showScore ? (
          <div className="team-score num" style={compact ? { fontSize: 26 } : undefined}>
            {g.away ?? '…'}<span className="dim"> – </span>{g.home ?? '…'}
          </div>
        ) : (
          <div className="muted" style={{ fontWeight: 800 }}>@</div>
        )}
        {g?.detail && <div className="tiny muted">{g.detail}</div>}
      </div>
      <div className="team right">
        <div style={{ minWidth: 0 }}>
          <TeamName name={pool.home.name} />
          <div className="tiny muted team-hint">Home{(!pool.gameType || pool.gameType === 'squares') && ' · down the side'}</div>
        </div>
        <div className="team-badge" style={{ background: homeC }}>{pool.home.abbr}</div>
      </div>
    </div>
  );
}

// Pass `pool` to show "Share win" buttons; a pool with no price shows bragging rights instead of amounts.
export function Results({ summary, pool }) {
  const results = summary.results.filter((r) => !r.merged);
  const free = pool && !pool.priceCents;
  const [sharing, setSharing] = useState(null);
  const share = async (r) => {
    setSharing(r.period);
    try {
      const { shareWin } = await import('./winCard.js');
      await shareWin(pool, r);
    } finally {
      setSharing(null);
    }
  };
  return (
    <div className={`results${results.length === 5 ? ' overtime' : results.length === 2 ? ' halves' : ''}`}>
      {results.map((r) => (
        <div key={r.period + (r.winner?.idx ?? "")} className={`result ${r.winner ? 'won' : ''}`}>
          <div className="lbl">{r.label}</div>
          {free ? (
            <div className="amt brag" aria-label="Bragging rights">{r.pct ? '🏆' : '—'}</div>
          ) : (
            <div className="amt num money">{r.pct ? money(r.amount) : '—'}</div>
          )}
          {r.pending ? <div className="sc" role="status">Confirming score…</div> : r.score || r.detail ? (
            <>
              <div className="sc num">
                {r.detail || (r.score.away + ' – ' + r.score.home)}
              </div>
              <div className="who">{r.winner?.name || (r.winner ? 'Unclaimed' : !r.pct ? (free ? 'Not scored' : 'No payout') : 'Waiting on draw')}</div>
              {pool && r.winner?.name && (
                <button type="button" className="btn sm share-win" disabled={sharing === r.period} onClick={() => share(r)}>
                  {sharing === r.period ? 'Making image…' : 'Share win'}
                </button>
              )}
            </>
          ) : (
            <div className="sc">{free ? (r.pct ? 'Up for grabs' : 'Not scored') : <span className="money">{r.pct ? `${r.pct}% of pot` : 'Not paid out'}</span>}</div>
          )}
        </div>
      ))}
    </div>
  );
}

function shortName(name) {
  if (!name) return '';
  return name.length > 14 ? `${name.slice(0, 13)}…` : name;
}

// Phone cells fit about four characters, so show a label that reads without an ellipsis:
// short names as is, "Mark Smith" -> "MS", "Marcus" -> "Marc".
export function tinyName(name) {
  const n = String(name || '').trim();
  if (n.length <= 4) return n;
  const words = n.split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.slice(0, 3).map((w) => w[0].toUpperCase()).join('');
  return n.slice(0, 4);
}

export function Board({ data, mode = 'view', selected, mine, onCell, showPaid, keyboard = false }) {
  const { pool, squares, summary } = data;
  if (pool.gameType === 'margin' || pool.gameType === 'mvp') {
    return <Slots data={data} selected={selected} mine={mine} onCell={onCell} showPaid={showPaid} />;
  }
  const byIdx = new Map(squares.map((s) => [s.idx, s]));
  const winners = new Map();
  for (const r of summary.results) {
    if (r.winner) winners.set(r.winner.idx, [...(winners.get(r.winner.idx) || []), PERIOD_SHORT[r.period]]);
  }
  const drawn = Array.isArray(pool.rowDigits) && Array.isArray(pool.colDigits);
  let currentIdx = null;
  let hitRow = null;
  let hitCol = null;
  if (drawn && pool.game && pool.game.state === 'in' && Number.isFinite(pool.game.home) && Number.isFinite(pool.game.away)) {
    hitRow = pool.rowDigits.indexOf(pool.game.home % 10);
    hitCol = pool.colDigits.indexOf(pool.game.away % 10);
    currentIdx = hitRow * 10 + hitCol;
  }
  const homeC = teamColor(pool.home, '#1d4ed8');
  const awayC = teamColor(pool.away, '#b91c1c');
  const interactive = mode !== 'view';

  const cells = [];
  for (let i = 0; i < 100; i++) {
    const sq = byIdx.get(i);
    const w = winners.get(i);
    const isSel = selected?.has(i);
    const isMine = mine?.has(i);
    const cls = ['cell'];
    if (!sq) cls.push('empty');
    else cls.push('taken');
    if (isMine) cls.push('mine');
    if (isSel) cls.push('selected');
    if (w) cls.push('winner');
    if (i === currentIdx && !w) cls.push('current');
    if (!sq && mode === 'player' && pool.status !== 'open') cls.push('locked-empty');
    const r = Math.floor(i / 10);
    const c = i % 10;
    cells.push(
      <div
        key={i}
        className={cls.join(' ')}
        style={{ gridRow: r + 3, gridColumn: c + 3 }}
        onClick={interactive ? () => onCell?.(i, sq) : undefined}
        title={sq ? `${sq.name}${w ? ` · won ${w.join(', ')}` : ''}` : `Square ${i}`}
        role={interactive ? 'button' : undefined}
        tabIndex={interactive && keyboard && !sq ? 0 : undefined}
        onKeyDown={interactive && keyboard && !sq ? (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onCell?.(i, sq);
          }
        } : undefined}
        aria-label={sq ? `Square ${i}, ${sq.name}` : `Square ${i}, open`}
      >
        {w && <span className="wtag">{w.join('·')}</span>}
        {sq ? <span className="nm"><span className="nm-full">{shortName(sq.name)}</span><span className="nm-tiny">{tinyName(sq.name)}</span></span> : <span className="plus">{isSel ? '✓' : pool.status === 'open' && pool.activated !== false ? '+' : ''}</span>}
        {showPaid && sq && <span className={sq.paid ? 'paid' : 'unpaid'} />}
      </div>,
    );
  }

  return (
    <div className="board-scroll">
      <div className={`board ${interactive ? '' : 'readonly'}`}>
        <div className="corner">{drawn ? '' : 'Awaiting draw'}</div>
        <div className="axis-top" style={{ background: awayC }}>{pool.away.name}</div>
        <div className="axis-side" style={{ background: homeC }}>{pool.home.name}</div>
        {Array.from({ length: 10 }, (_, c) => (
          <div key={`c${c}`} className={`digit num ${drawn ? '' : 'unknown'} ${c === hitCol ? 'hit' : ''}`} style={{ gridRow: 2, gridColumn: c + 3 }}>
            {drawn ? pool.colDigits[c] : '?'}
          </div>
        ))}
        {Array.from({ length: 10 }, (_, r) => (
          <div key={`r${r}`} className={`digit num ${drawn ? '' : 'unknown'} ${r === hitRow ? 'hit' : ''}`} style={{ gridRow: r + 3, gridColumn: 2 }}>
            {drawn ? pool.rowDigits[r] : '?'}
          </div>
        ))}
        {cells}
      </div>
    </div>
  );
}

const drawTimeFormat = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
});

export function DrawTimestamp({ drawnAt }) {
  if (!drawnAt) return null;
  return (
    <p className="board-draw-time small muted">
      Numbers drawn <time dateTime={drawnAt}>{drawTimeFormat.format(new Date(drawnAt))}</time>
    </p>
  );
}

export function DrawVerification({ pool, inline = false }) {
  if (!pool.drawSeed) return null;
  const fingerprint = JSON.stringify([pool.drawSeed, pool.rowDigits, pool.colDigits, pool.slotMap, pool.config]);
  return <DrawCheck key={fingerprint} pool={pool} inline={inline} />;
}

function DrawCheck({ pool, inline }) {
  const [result, setResult] = useState('');
  const check = async () => {
    setResult('checking');
    try {
      setResult(await verifyDraw(pool) ? 'verified' : 'mismatch');
    } catch {
      setResult('unavailable');
    }
  };
  return (
    <div className={`${inline ? 'board-draw-verification no-print' : 'card'} small muted draw-verification`}>
      <button className="btn sm" type="button" onClick={check} disabled={result === 'checking'}>
        {result === 'checking' ? 'Checking…' : 'Verify draw'}
      </button>
      <div role="status">
        {result === 'verified' && <span style={{ color: 'var(--green)' }}>✓ Verified. The draw matches the seed.</span>}
        {result === 'mismatch' && <span className="error">Draw mismatch. Check with the commissioner before paying out.</span>}
        {result === 'unavailable' && 'Unable to verify. Open the secure board link in a modern browser and try again.'}
      </div>
      <details>
        <summary>Draw verification</summary>
        <p>Drawn {fmtTime(pool.drawnAt)}. Your device checks the assignments against this published seed.</p>
        <code>{pool.drawSeed}</code>
      </details>
    </div>
  );
}

export function Legend({ admin, player }) {
  return (
    <div className="legend">
      <span><i style={{ background: '#0e1626' }} />Open</span>
      <span><i style={{ background: '#172238' }} />Taken</span>
      {player && <span><i style={{ background: '#0f3323', borderColor: '#1f7a48' }} />Yours</span>}
      {player && <span><i style={{ background: 'var(--green)', borderColor: 'var(--green)' }} />Selected</span>}
      <span><i style={{ background: 'var(--gold)', borderColor: 'var(--gold)' }} />Winner</span>
      <span><i style={{ border: '2px dashed var(--gold)', background: 'rgba(245, 179, 1, 0.12)' }} />Current score</span>
      {admin && <span className="money"><i style={{ background: 'var(--red)', borderRadius: '50%' }} />Unpaid</span>}
      {admin && <span className="money"><i style={{ background: 'var(--green)', borderRadius: '50%' }} />Paid</span>}
    </div>
  );
}
