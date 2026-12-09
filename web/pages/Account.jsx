import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, money } from '../lib.js';
import { TopBar } from './Home.jsx';

export default function Account({ config, refresh }) {
  const nav = useNavigate();
  const user = config.user;
  const b = config.billing;
  const [name, setName] = useState(user.name || '');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [msg, setMsg] = useState({});
  const saveName = async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/profile', { method: 'PATCH', body: { name } });
      await refresh();
      setMsg({ name: 'Saved' });
    } catch (ex) {
      setMsg({ nameErr: ex.message });
    }
  };
  const savePw = async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/password', { method: 'POST', body: pw });
      setPw({ current: '', next: '' });
      setMsg({ pw: 'Password changed. Other devices are now logged out.' });
    } catch (ex) {
      setMsg({ pwErr: ex.message });
    }
  };
  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    await refresh();
    nav('/', { replace: true });
  };
  return (
    <>
      <TopBar right={<button className="btn ghost sm" onClick={() => nav('/')}>Back to pools</button>} />
      <div className="wrap stack" style={{ maxWidth: 560 }}>
        <h1>Account</h1>
        <div className="card stack">
          <div className="spread">
            <div>
              <div style={{ fontWeight: 700 }}>{user.email}</div>
              <div className="small muted">
                {user.isOwner
                  ? 'Site owner · unlimited boards'
                  : b.enabled
                    ? `${user.freeBoardsLeft} free board${user.freeBoardsLeft === 1 ? '' : 's'} left · then ${money(b.priceCents)} per board`
                    : 'Unlimited boards'}
              </div>
            </div>
            <button className="btn danger sm" onClick={logout}>Log out</button>
          </div>
        </div>
        <form className="card stack" onSubmit={saveName}>
          <h2>Profile</h2>
          <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
          {msg.name && <div className="success">{msg.name}</div>}
          {msg.nameErr && <div className="error">{msg.nameErr}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary">Save</button></div>
        </form>
        <form className="card stack" onSubmit={savePw}>
          <h2>Change password</h2>
          <label className="field">Current password<input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" required /></label>
          <label className="field">New password<input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" minLength={8} required /></label>
          {msg.pw && <div className="success">{msg.pw}</div>}
          {msg.pwErr && <div className="error">{msg.pwErr}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary">Change password</button></div>
        </form>
      </div>
    </>
  );
}
