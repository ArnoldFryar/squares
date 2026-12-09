import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money, fmtTime } from '../lib.js';
import { StatusPill, Spinner, teamColor } from '../components.jsx';

export function TopBar({ right }) {
  return (
    <div className="topbar no-print">
      <Link to="/" className="brand">
        <img src="/icon.svg" alt="" />
        Squares
      </Link>
      <div className="row">{right}</div>
    </div>
  );
}

export function Login({ onLogin }) {
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('/api/admin/login', { method: 'POST', body: { password } });
      onLogin();
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar />
      <div className="wrap" style={{ maxWidth: 420, paddingTop: '8vh' }}>
        <form className="card stack" onSubmit={submit}>
          <div>
            <h1>Commissioner login</h1>
            <p className="muted small" style={{ marginBottom: 0 }}>
              Players don't need to log in. They join from the link you share.
            </p>
          </div>
          <label className="field">
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="current-password" />
          </label>
          {err && <div className="error">{err}</div>}
          <button className="btn primary block" disabled={busy || !password}>{busy ? 'Checking…' : 'Log in'}</button>
        </form>
      </div>
    </>
  );
}

export default function Home({ onLogout }) {
  const [pools, setPools] = useState(null);
  const [err, setErr] = useState('');
  const nav = useNavigate();
  useEffect(() => {
    api('/api/admin/pools').then((d) => setPools(d.pools)).catch((e) => setErr(e.message));
  }, []);
  const logout = async () => {
    await api('/api/admin/logout', { method: 'POST' });
    onLogout();
  };
  return (
    <>
      <TopBar
        right={
          <>
            <button className="btn ghost sm" onClick={logout}>Log out</button>
            <button className="btn primary sm" onClick={() => nav('/admin/new')}>+ New pool</button>
          </>
        }
      />
      <div className="wrap stack">
        <div className="spread">
          <h1>Your pools</h1>
        </div>
        {err && <div className="error">{err}</div>}
        {!pools ? (
          <Spinner />
        ) : pools.length === 0 ? (
          <div className="card empty-state">
            <img src="/icon.svg" alt="" width="64" height="64" />
            <h2>No pools yet</h2>
            <p className="muted" style={{ margin: 0, maxWidth: 380 }}>
              Pick a game, set a price per square and share the link. Players claim squares from their phones, and you track who's paid.
            </p>
            <button className="btn primary" onClick={() => nav('/admin/new')}>Create your first pool</button>
          </div>
        ) : (
          <div className="pools">
            {pools.map((p) => (
              <Link key={p.slug} to={`/admin/p/${p.slug}`} className="card pool-card">
                <div className="spread">
                  <StatusPill status={p.status} />
                  <span className="small muted">{fmtTime(p.gameTime)}</span>
                </div>
                <div>
                  <h2 style={{ marginBottom: 6 }}>{p.name}</h2>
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
                    <span className="num"><b>{p.claimed}</b>/100 claimed</span>
                    <span className="num muted">
                      {p.paid}/{p.claimed} paid · {money(p.claimed * p.priceCents)}
                    </span>
                  </div>
                  <div className="progress"><div style={{ width: `${p.claimed}%` }} /></div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
