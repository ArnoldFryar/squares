import { TYPES } from '../../shared/games.js';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, money, fmtTime } from '../lib.js';
import { Spinner, Modal } from '../components.jsx';
import { TopBar } from './Home.jsx';

export default function Owner() {
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [reset, setReset] = useState(null);
  const load = () => api('/api/owner/overview').then(setData).catch((e) => setErr(e.message));
  useEffect(() => {
    load();
  }, []);
  const doReset = async (u) => {
    try {
      setReset(await api(`/api/owner/users/${u.id}/reset-link`, { method: 'POST' }));
    } catch (e) {
      setErr(e.message);
    }
  };
  return (
    <>
      <TopBar right={<button className="btn ghost sm" onClick={() => nav('/')}>Back to pools</button>} />
      <div className="wrap stack">
        <div className="spread">
          <h1>Owner</h1>
          {data && (
            <span className={`pill ${data.billing.enabled ? (data.billing.testMode ? 'gold' : 'green') : 'gray'}`}>
              {data.billing.enabled ? (data.billing.testMode ? 'Stripe test mode' : 'Stripe live') : 'Billing off'}
            </span>
          )}
        </div>
        {err && <div className="error">{err}</div>}
        {!data ? (
          <Spinner />
        ) : (
          <>
            <div className="stats">
              <div className="stat"><div className="k">Revenue</div><div className="v num" style={{ color: 'var(--green)' }}>{money(data.totals.revenue_cents)}</div></div>
              <div className="stat"><div className="k">Last 30 days</div><div className="v num">{money(data.totals.revenue_30d_cents)}</div></div>
              <div className="stat"><div className="k">Commissioners</div><div className="v num">{data.totals.users}</div></div>
              <div className="stat"><div className="k">Boards (paid)</div><div className="v num">{data.totals.boards} <span className="dim" style={{ fontSize: 15 }}>({data.totals.paid_boards})</span></div></div>
            </div>
            <div className="card">
              <div className="card-title"><h2>Commissioners</h2></div>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Email</th><th>Joined</th><th>Source</th><th>Last login</th><th>Boards</th><th>Paid</th><th /></tr></thead>
                  <tbody>
                    {data.users.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <div style={{ fontWeight: 700 }}>{u.email}</div>
                          <div className="tiny muted">{u.name}{u.is_owner ? ' · owner' : ''}</div>
                        </td>
                        <td className="small muted">{fmtTime(u.created_at)}</td>
                        <td className="small">
                          {u.signup_source?.source || 'Unknown'}
                          {u.signup_source?.medium && <div className="tiny muted">{u.signup_source.medium}</div>}
                          {u.signup_source?.campaign && <div className="tiny muted">{u.signup_source.campaign}</div>}
                          {u.signup_source?.content && <div className="tiny muted">{u.signup_source.content}</div>}
                        </td>
                        <td className="small muted">{u.last_login_at ? fmtTime(u.last_login_at) : '—'}</td>
                        <td className="num">{u.boards}</td>
                        <td className="num">{money(u.paid_cents)}</td>
                        <td style={{ textAlign: 'right' }}>{!u.is_owner && <button className="btn sm" onClick={() => doReset(u)}>Reset link</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <div className="card-title"><h2>Recent payments</h2></div>
              {data.payments.length === 0 ? (
                <div className="small muted">No payments yet.</div>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>When</th><th>Commissioner</th><th>Board</th><th>Amount</th><th>Status</th></tr></thead>
                    <tbody>
                      {data.payments.map((p, i) => (
                        <tr key={i}>
                          <td className="small muted">{fmtTime(p.paid_at || p.created_at)}</td>
                          <td className="small">{p.email || '—'}</td>
                          <td className="small">{p.pool_name || 'Deleted board'} {TYPES[p.game_type]}</td>
                          <td className="num">{money(p.amount_cents)}</td>
                          <td>{p.status === 'paid' ? <span className="pill green">Paid</span> : <span className="pill gray">Started</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {reset && (
        <Modal onClose={() => setReset(null)}>
          <h2>Password reset link</h2>
          <p className="muted" style={{ margin: 0 }}>Send this to {reset.email}. It works once, for 1 hour, and their current password keeps working until they use it.</p>
          <code style={{ fontSize: 13, padding: 12, background: 'var(--bg)', borderRadius: 10, wordBreak: 'break-all' }}>{reset.link}</code>
          <button className="btn primary block" onClick={() => navigator.clipboard?.writeText(reset.link).then(() => setReset(null), () => {})}>Copy link</button>
          <button className="btn ghost block" onClick={() => setReset(null)}>Close</button>
        </Modal>
      )}
    </>
  );
}
