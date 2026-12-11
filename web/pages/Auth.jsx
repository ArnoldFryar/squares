import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Footer, CONTACT_EMAIL } from '../components.jsx';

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
          {!signup && <div className="small" style={{ textAlign: 'center' }}><Link to="/forgot">Forgot your password?</Link></div>}
        </form>
      </div>
      <Footer />
    </>
  );
}

export function ForgotPassword({ config }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      await api('/api/auth/forgot', { method: 'POST', body: { email } });
      setSent(true);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  const mailto = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('GotSquares password reset')}&body=${encodeURIComponent(`Please reset the password for my account: ${email || '(your account email)'}`)}`;
  return (
    <>
      <TopBar />
      <div className="wrap" style={{ maxWidth: 420, paddingTop: '6vh' }}>
        <div className="card stack">
          <div>
            <h1>Reset your password</h1>
            <p className="muted small" style={{ marginBottom: 0 }}>
              {config?.emailReset ? "Enter your account email and we'll send you a reset link." : "Email us from your account address and we'll send you a reset link."}
            </p>
          </div>
          {sent ? (
            <div className="stack">
              <div className="pill green" style={{ alignSelf: 'flex-start' }}>Check your email</div>
              <p className="small" style={{ margin: 0 }}>If an account exists for {email}, a reset link is on its way. It works for 1 hour. Check spam if you don't see it.</p>
            </div>
          ) : config?.emailReset ? (
            <form className="stack" onSubmit={submit}>
              <label className="field">
                Email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus />
              </label>
              {err && <div className="error">{err}</div>}
              <button className="btn primary block" disabled={busy}>{busy ? 'One sec…' : 'Send reset link'}</button>
            </form>
          ) : (
            <a className="btn primary block" href={mailto}>Email us for a reset link</a>
          )}
          <div className="small muted" style={{ textAlign: 'center' }}>Remembered it? <Link to="/login">Log in</Link></div>
        </div>
      </div>
      <Footer />
    </>
  );
}

export function ResetPassword({ onDone }) {
  const nav = useNavigate();
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (pw !== pw2) return setErr("Passwords don't match");
    setBusy(true);
    setErr('');
    try {
      await api('/api/auth/reset', { method: 'POST', body: { token, password: pw } });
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
            <h1>Choose a new password</h1>
            <p className="muted small" style={{ marginBottom: 0 }}>You'll be logged in once it's saved.</p>
          </div>
          {!token && <div className="error">This link is missing its reset code. Open the link from your email again, or <Link to="/forgot">ask for a new one</Link>.</div>}
          <label className="field">
            New password
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" autoFocus />
          </label>
          <label className="field">
            Confirm new password
            <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required minLength={8} autoComplete="new-password" />
          </label>
          {err && <div className="error">{err}{/expired|used|invalid/i.test(err) && <> <Link to="/forgot">Get a new link</Link></>}</div>}
          <button className="btn primary block" disabled={busy || !token}>{busy ? 'Saving…' : 'Save password'}</button>
        </form>
      </div>
      <Footer />
    </>
  );
}
