import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Footer } from '../components.jsx';

export function AuthForm({ mode, onDone }) {
  const nav = useNavigate();
  const signup = mode === 'signup';
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api(signup ? '/api/auth/signup' : '/api/auth/login', { method: 'POST', body: f });
      await onDone();
      nav('/', { replace: true });
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TopBar />
      <div className="wrap" style={{ maxWidth: 420, paddingTop: '6vh' }}>
        <form className="card stack" onSubmit={submit}>
          <div>
            <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
            <p className="muted small" style={{ marginBottom: 0 }}>
              {signup ? 'Run squares pools for your crew. Players never need an account.' : 'Log in to manage your pools.'}
            </p>
          </div>
          {signup && (
            <label className="field">
              Your name
              <input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={60} autoComplete="name" placeholder="Shown to you only" />
            </label>
          )}
          <label className="field">
            Email
            <input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} required autoComplete="email" autoFocus />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              value={f.password}
              onChange={(e) => set('password', e.target.value)}
              required
              minLength={signup ? 8 : undefined}
              autoComplete={signup ? 'new-password' : 'current-password'}
              placeholder={signup ? 'At least 8 characters' : ''}
            />
          </label>
          {err && <div className="error">{err}</div>}
          {signup && (
            <div className="tiny muted">
              By creating an account you agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy">Privacy Policy</Link>, and confirm you're 18 or older.
            </div>
          )}
          <button className="btn primary block" disabled={busy}>{busy ? 'One sec…' : signup ? 'Create account' : 'Log in'}</button>
          <div className="small muted" style={{ textAlign: 'center' }}>
            {signup ? (
              <>Already have an account? <Link to="/login">Log in</Link></>
            ) : (
              <>New here? <Link to="/signup">Create an account</Link></>
            )}
          </div>
          {!signup && <div className="tiny dim" style={{ textAlign: 'center' }}>Forgot your password? Contact the site owner for a reset.</div>}
        </form>
      </div>
      <Footer />
    </>
  );
}
