import { TYPES } from '../../shared/games.js';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money, fmtTime } from '../lib.js';
import { StatusPill, Spinner, teamColor, Footer } from '../components.jsx';

export function TopBar({ right }) {
  return (
    <div className="topbar no-print">
      <Link to="/" className="brand">
        <img src="/icon.svg" alt="" />
        GotSquares
      </Link>
      <div className="row">{right}</div>
    </div>
  );
}

export function AccountNav({ user }) {
  return (
    <>
      {user?.isOwner && <Link className="btn ghost sm" to="/owner">Owner</Link>}
      <Link className="btn ghost sm" to="/account">Account</Link>
    </>
  );
}

export default function Home({ config }) {
  const user = config.user;
  const b = config.billing;
  const [pools, setPools] = useState(null);
  const [all, setAll] = useState(false);
  const [err, setErr] = useState('');
  const nav = useNavigate();
  useEffect(() => {
    setPools(null);
    api(`/api/admin/pools${all ? '?all=1' : ''}`).then((d) => setPools(d.pools)).catch((e) => setErr(e.message));
  }, [all]);

  const groups = new Map();
  for (const pool of pools || []) {
    const key = pool.partySlug || 'individual';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(pool);
  }

  const allowance =
    !user.isOwner && b.enabled
      ? user.freeBoardsLeft > 0
        ? `You have ${user.freeBoardsLeft} free board${user.freeBoardsLeft === 1 ? '' : 's'} left. After that, boards are ${money(b.priceCents)} each.`
        : `New boards are ${money(b.priceCents)} each. You set it up first and pay when you're ready to share.`
      : null;

  return (
    <>
      <TopBar
        right={
          <>
            <AccountNav user={user} />
            <button className="btn primary sm" onClick={() => nav('/admin/new')}>+ New pool</button>
          </>
        }
      />
      <div className="wrap stack">
        <div className="spread">
          <h1>{user.name ? `${user.name.split(' ')[0]}'s pools` : 'Your pools'}</h1>
          {user.isOwner && (
            <div className="seg">
              <button className={!all ? 'on' : ''} onClick={() => setAll(false)}>Mine</button>
              <button className={all ? 'on' : ''} onClick={() => setAll(true)}>All boards</button>
            </div>
          )}
        </div>
        {allowance && <div className="small muted">{allowance}</div>}
        {err && <div className="error">{err}</div>}
        {!pools ? (
          <Spinner />
        ) : pools.length === 0 ? (
          <div className="card empty-state">
            <img src="/icon.svg" alt="" width="64" height="64" />
            <h2>No pools yet</h2>
            <p className="muted" style={{ margin: 0, maxWidth: 380 }}>
              Pick a game and share the link. Players join from their phones, and you track who’s paid.
            </p>
            <button className="btn primary" onClick={() => nav('/admin/new')}>Create your first pool</button>
          </div>
        ) : (
          Array.from(groups).map(([id, group]) => (
            <div key={id} className="stack">
              {group[0].partySlug && <Link to={'/g/' + id}>{group[0].away.abbr} @ {group[0].home.abbr} · Party page</Link>}
              <div className="pools">
                {group.map((p) => (
                  <Link key={p.slug} to={`/admin/p/${p.slug}`} className="card pool-card">
                    <div className="spread">
                      <div className="row">
                        <b className="small">{TYPES[p.gameType]}</b>
                        {p.activated ? <StatusPill status={p.status} /> : <span className="pill gold">Needs activation</span>}
                      </div>
                      <span className="small muted">{fmtTime(p.gameTime)}</span>
                    </div>
                    <div>
                      <h2 style={{ marginBottom: 6 }}>{p.name}</h2>
                      {p.ownerEmail && <div className="tiny muted" style={{ marginBottom: 6 }}>{p.ownerEmail}</div>}
                      <div className="row small">
                        <span className="pill gray" style={{ borderColor: teamColor(p.away, '#475569'), textTransform: 'none' }}>{p.away.abbr}</span>
                        <span className="muted">@</span>
                        <span className="pill gray" style={{ borderColor: teamColor(p.home, '#475569'), textTransform: 'none' }}>{p.home.abbr}</span>
                        {p.game && p.game.state !== 'pre' && (
                          <span className="num muted">
                            {p.game.away}–{p.game.home} · {p.game.detail}
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="spread small">
                        <span className="num"><b>{p.claimed}</b>{p.gameType === 'props' ? (p.claimed === 1 ? ' entry' : ' entries') : '/' + p.slotCount + ' claimed'}</span>
                        <span className="num muted">
                          {p.paid}/{p.claimed} paid<span className="money"> · {money(p.claimed * p.priceCents)}</span>
                        </span>
                      </div>
                      {!!p.slotCount && <div className="progress"><div style={{ width: `${100 * p.claimed / p.slotCount}%` }} /></div>}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
      <Footer />
    </>
  );
}
