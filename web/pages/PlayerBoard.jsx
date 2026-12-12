import { PartyLinks, PropEntry, unit } from '../Games.jsx';
import { slotLabel, TYPES } from '../../shared/games.js';
import { useMemo, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, usePool, money, fmtTime, getClaims, saveClaims, getProfile, saveProfile, shareLink } from '../lib.js';
import { Board, Matchup, Results, StatusPill, Modal, Toast, Spinner, Legend, Footer, DrawTimestamp, DrawVerification, RunYourOwn, RUN_OWN_URL } from '../components.jsx';
import { AnnouncementCard, useDismissed } from '../announcements.jsx';

export default function PlayerBoard() {
  const { slug } = useParams();
  const { data, error, reload } = usePool(`/api/pools/${slug}`, slug);
  const [selected, setSelected] = useState(() => new Set());
  const [claims, setClaims] = useState(() => getClaims(slug));
  const [sheet, setSheet] = useState(false);
  const [done, setDone] = useState(null);
  const [toast, setToast] = useState('');
  const clearToast = useCallback(() => setToast(''), []);
  const [hideAnnouncement, dismissAnnouncement] = useDismissed(slug, data?.pool?.announcement?.id);

  const taken = useMemo(() => new Set((data?.squares || []).map((s) => s.idx)), [data]);
  // Drop stale local claims (released or reassigned by the commissioner).
  const myClaims = useMemo(() => {
    if (!data) return claims;
    const byIdx = new Map(data.squares.map((s) => [s.idx, s]));
    return claims.filter((c) => {
      const sq = byIdx.get(c.idx);
      return sq && (!c.name || sq.name === c.name);
    });
  }, [claims, data]);
  const mine = useMemo(() => new Set(myClaims.map((c) => c.idx)), [myClaims]);

  if (error?.status === 404) {
    return (
      <div className="wrap empty-state">
        <h1>Pool not found</h1>
        <p className="muted">Double-check the link with whoever sent it.</p>
      </div>
    );
  }
  if (!data) return <Spinner />;
  const { pool, summary } = data;
  const sheetGame = pool.gameType === 'props';
  const label = unit(pool);
  const open = !sheetGame && !!pool.slotCount && pool.status === 'open' && pool.activated;
  const max = pool.maxPerPlayer;
  const room = max ? Math.max(0, max - mine.size) : pool.slotCount;

  const onCell = (idx, sq) => {
    if (sq) {
      setToast(mine.has(idx) ? `${label} ${idx} is yours` : `${label} ${idx}: ${sq.name}`);
      return;
    }
    if (!open) {
      setToast(pool.activated ? 'The board is locked' : "The board isn't open yet");
      return;
    }
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else if (next.size >= room) {
        setToast(max ? `Limit is ${max} ${label}s per player` : 'Limit reached');
        return prev;
      } else next.add(idx);
      return next;
    });
  };

  const release = async (c) => {
    try {
      await api(`/api/pools/${slug}/release`, { method: 'POST', body: { idx: c.idx, token: c.token } });
      const next = claims.filter((x) => x.idx !== c.idx);
      setClaims(next);
      saveClaims(slug, next);
      setToast(`Released ${label} ${c.idx}`);
      reload();
    } catch (e) {
      setToast(e.message);
    }
  };

  const share = async () => {
    const r = await shareLink(slug, pool.name);
    if (r === 'copied') setToast('Link copied');
  };

  const mySquares = myClaims.slice().sort((a, b) => a.idx - b.idx);
  const myWins = summary.results.filter((r) => r.winner && mine.has(r.winner.idx));

  return (
    <>
      <div className="topbar no-print">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" />
          GotSquares
        </Link>
        <button className="btn sm" onClick={share}>Share</button>
      </div>
      <div className={`wrap stack${pool.priceCents ? '' : ' free-board'}`}>
        <div className="card stack">
          <div className="spread">
            <div className="stack" style={{ gap: 4 }}>
              <div className="row">
                <StatusPill status={!pool.activated ? 'pending' : pool.status} />
                {pool.gameTime && <span className="small muted">{fmtTime(pool.gameTime)}</span>}
              </div>
              <h1>{pool.name}</h1>
            </div>
            <div className="row small muted">
              <span className="money"><b className="num" style={{ color: 'var(--text)' }}>{pool.priceCents ? money(pool.priceCents) : 'Free'}</b> / {label}</span>
              <span className="money">·</span>
              <span><b className="num" style={{ color: 'var(--text)' }}>{summary.claimed}</b>{sheetGame ? (summary.claimed === 1 ? ' entry' : ' entries') : "/" + pool.slotCount + " taken"}</span>
              <span className="money">·</span>
              <span className="money">Pot <b className="num" style={{ color: 'var(--text)' }}>{money(summary.pot)}</b></span>
            </div>
          </div>
          <Matchup pool={pool} />
        </div>

        <PartyLinks pool={pool} />
        {pool.announcement && !hideAnnouncement && (
          <AnnouncementCard announcement={pool.announcement} onDismiss={dismissAnnouncement} />
        )}

        {!pool.activated && (
          <div className="card small" style={{ borderColor: '#6b4f00', background: '#221a03', color: '#fde68a' }}>
            This board isn't open yet. The commissioner is still setting it up, so check back soon.
          </div>
        )}

        {myWins.length > 0 && (
          <div className="success">
            🏆 You hit {myWins.map((r) => r.label).join(', ')}<span className="money"> ({myWins.map((r) => money(r.amount)).join(', ')})</span>.{pool.priceCents ? ' See the commissioner to collect.' : ' Bragging rights are yours.'}
          </div>
        )}

        {sheetGame ? <PropEntry key={pool.config.revision} data={data} reload={reload} /> : <div className="card">
          <div className="card-title">
            <h2>{TYPES[pool.gameType]}</h2>
            <span className="small muted">
              {open ? `${max ? `Pick up to ${max} · tap to select` : 'Tap open ' + label + 's'}${pool.autoDraw ? ' · draws when full or at kickoff' : ''}` : !pool.activated ? 'Waiting for activation' : pool.drawnAt ? 'Draw complete' : pool.slotCount ? 'Claims paused · waiting for the draw' : 'Waiting for the roster'}
            </span>
          </div>
          <Board data={data} mode="player" selected={selected} mine={mine} onCell={onCell} />
          <DrawTimestamp drawnAt={pool.drawnAt} />
          <DrawVerification pool={pool} inline />
          {pool.gameType === 'squares' && <Legend player />}
        </div>}

        <div className="card">
          <div className="card-title">
            <h2><span className="money">Payouts</span><span className="record-only">Winners</span></h2>
            <span className="small muted">{pool.priceCents ? (pool.gameType === "squares" ? "Last digit of each team's score" : TYPES[pool.gameType]) : '🏆 Winners get bragging rights'}</span>
          </div>
          {sheetGame && !summary.complete ? <div className="small muted">1st {pool.payouts.place1}% · 2nd {pool.payouts.place2}% · 3rd {pool.payouts.place3}%</div> :
            <Results summary={summary} pool={pool} />}
          {pool.gameType === 'mvp' && !pool.award && <p>Waiting for {pool.config.award}</p>}
        </div>

        {pool.status === 'final' && <RunYourOwn final />}

        {mySquares.length > 0 && (
          <div className="card">
            <div className="card-title">
              <h2>Your {label}s</h2>
              <span className="small muted num">{mySquares.length}<span className="money"> · {money(mySquares.length * pool.priceCents)}</span></span>
            </div>
            <div className="row">
              {mySquares.map((c) => {
                const r = Math.floor(c.idx / 10);
                const col = c.idx % 10;
                const nums = pool.rowDigits ? `${pool.away.abbr} ${pool.colDigits[col]} · ${pool.home.abbr} ${pool.rowDigits[r]}` : pool.gameType === 'squares' ? `Square ${c.idx}` : slotLabel(pool, c.idx);
                return (
                  <span key={c.idx} className="pill gray" style={{ textTransform: 'none', letterSpacing: 0, padding: '6px 10px' }}>
                    {nums}
                    {open && (
                      <button className="btn ghost sm" style={{ minHeight: 0, padding: '0 4px' }} onClick={() => release(c)} title="Release">✕</button>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {(pool.paymentInfo || pool.notes) && (
          <div className="grid2">
            {pool.paymentInfo && (
              <div className="card">
                <h3 style={{ marginBottom: 8 }}>How to pay</h3>
                <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{pool.paymentInfo}</div>
                <div className="tiny dim" style={{ marginTop: 8 }}>Payments are handled directly with the commissioner, not in this app.</div>
              </div>
            )}
            {pool.notes && (
              <div className="card">
                <h3 style={{ marginBottom: 8 }}>Rules & notes</h3>
                <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{pool.notes}</div>
              </div>
            )}
          </div>
        )}

        {pool.status !== 'final' && <RunYourOwn />}
      </div>

      <Footer />

      {open && selected.size > 0 && (
        <div className="actionbar">
          <div className="inner">
            <div>
              <div style={{ fontWeight: 800 }} className="num">
                {selected.size} {label}{selected.size > 1 ? 's' : ''} · {money(selected.size * pool.priceCents)}
              </div>
              <button className="btn ghost sm" style={{ padding: 0, minHeight: 0 }} onClick={() => setSelected(new Set())}>Clear</button>
            </div>
            <button className="btn primary" onClick={() => setSheet(true)}>Claim {label}s</button>
          </div>
        </div>
      )}

      {sheet && (
        <ClaimSheet
          pool={pool}
          count={selected.size}
          onClose={() => setSheet(false)}
          onSubmit={async (name, contact, updates) => {
            const key = (value) => value?.trim().toLowerCase().replace(/\s+/g, ' ');
            const previousToken = myClaims.find((c) => key(c.name) === key(name))?.token;
            const res = await api(`/api/pools/${slug}/claim`, { method: 'POST', body: { name, contact, updates, previousToken, indices: [...selected] } });
            saveProfile({ name, contact, updates });
            const next = [...claims.filter((c) => !res.claims.some((x) => x.idx === c.idx)), ...res.claims.map((c) => ({ ...c, name }))];
            setClaims(next);
            saveClaims(slug, next);
            setSelected(new Set());
            setSheet(false);
            setDone({ count: res.claims.length, total: res.claims.length * pool.priceCents });
            reload();
          }}
          onConflict={() => {
            setSelected((prev) => new Set([...prev].filter((i) => !taken.has(i))));
            reload();
          }}
        />
      )}

      {done && (
        <Modal onClose={() => setDone(null)}>
          <h2>You're in! 🎉</h2>
          <p className="muted" style={{ margin: 0 }}>
            {done.count} {label}{done.count > 1 ? 's' : ''} claimed{done.total ? `. You owe ${money(done.total)}.` : '.'}
          </p>
          {pool.paymentInfo && (
            <div className="card tight">
              <div className="tiny muted" style={{ fontWeight: 800, letterSpacing: '0.08em', marginBottom: 6 }}>HOW TO PAY</div>
              <div className="small" style={{ whiteSpace: 'pre-wrap' }}>{pool.paymentInfo}</div>
            </div>
          )}
          <p className="small dim" style={{ margin: 0 }}>{pool.drawnAt ? 'The draw is complete.' : pool.autoDraw ? 'The draw happens when the board fills, at kickoff, or when the commissioner starts it.' : 'The commissioner will start the draw.'} This page updates live.</p>
          <button className="btn primary block" onClick={() => setDone(null)}>Got it</button>
          <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>
            Running a pool for your own group? <a href={RUN_OWN_URL}>Your first board is free.</a>
          </p>
        </Modal>
      )}
      <Toast text={toast} onDone={clearToast} />
    </>
  );
}

function ClaimSheet({ pool, count, onClose, onSubmit, onConflict }) {
  const profile = getProfile();
  const [name, setName] = useState(profile.name || '');
  const [contact, setContact] = useState(profile.contact || '');
  const [updates, setUpdates] = useState(profile.updates !== false);
  const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.trim());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await onSubmit(name.trim(), contact.trim(), isEmail && updates);
    } catch (ex) {
      setErr(ex.message);
      if (ex.status === 409) onConflict();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div>
          <h2>Claim {count} {unit(pool)}{count > 1 ? 's' : ''}</h2>
          <div className="small muted" style={{ marginTop: 4 }}>
            {pool.priceCents ? `${money(count * pool.priceCents)} total, paid to the commissioner offline.` : 'Free pool.'}
          </div>
        </div>
        <label className="field">
          Your name (shown on the board)
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus required placeholder="e.g. Mike R." />
        </label>
        <label className="field">
          Email or phone (optional, only the commissioner sees it)
          <input value={contact} onChange={(e) => setContact(e.target.value)} maxLength={80} placeholder="Add an email to hear if you win" />
        </label>
        {isEmail && (
          <label className="check small" style={{ fontWeight: 500 }}>
            <input type="checkbox" checked={updates} onChange={(e) => setUpdates(e.target.checked)} />
            Also email me announcements from the commissioner about this board
          </label>
        )}
        {err && <div className="error">{err}</div>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !name.trim()}>{busy ? 'Claiming…' : 'Claim'}</button>
        </div>
      </form>
    </Modal>
  );
}
