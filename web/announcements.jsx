import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from './lib.js';
import { Modal, Spinner } from './components.jsx';

export const ANNOUNCE_MAX = 500;

export function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// The pinned message from the commissioner, shown above the board.
export function AnnouncementCard({ announcement: a, onDismiss, actions, tv = false }) {
  if (!a) return null;
  return (
    <div className={`announcement${tv ? ' tv-announcement' : ''}`} role="status">
      <div className="announcement-icon" aria-hidden="true">📣</div>
      <div className="announcement-body">
        <div className="announcement-meta">
          <b>{a.author || 'Commissioner'}</b>
          <span className="announcement-tag">Commissioner</span>
          <span className="dim">{timeAgo(a.at)}</span>
        </div>
        <div className="announcement-text">{a.body}</div>
        {actions && <div className="row announcement-actions">{actions}</div>}
      </div>
      {onDismiss && (
        <button className="announcement-close" onClick={onDismiss} aria-label="Hide this announcement" title="Hide">✕</button>
      )}
    </div>
  );
}

const dismissKey = (slug) => `sq_announce_hidden_${slug}`;

// Players can hide an announcement; a newer one shows again.
export function useDismissed(slug, id) {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(dismissKey(slug)); } catch { return null; }
  });
  const dismiss = () => {
    try { localStorage.setItem(dismissKey(slug), String(id)); } catch { /* private mode */ }
    setHidden(String(id));
  };
  return [id != null && hidden === String(id), dismiss];
}

const QUICK = [
  'Numbers get drawn at kickoff. Grab your squares now.',
  'Board is full. Numbers are drawn, good luck everyone!',
  'Reminder: please pay before the game starts.',
];

export function AnnounceModal({ data, base, run, config, onClose }) {
  const { pool, announcements: info } = data;
  const suggestions = pool.gameType === 'squares' ? QUICK : [
    pool.gameType === 'props' ? 'Remember to submit picks before kickoff.' : 'Claim your slot before the draw.',
    'Check the board for the latest results.',
    QUICK[2],
  ];
  const [body, setBody] = useState('');
  const subs = info?.subscribers || 0;
  const left = info?.emailsLeftToday ?? 0;
  const canEmail = config?.emailAlerts !== false && subs > 0 && left > 0;
  const [email, setEmail] = useState(canEmail);
  const [busy, setBusy] = useState(false);
  const replyTo = config?.user?.email;

  let emailNote;
  if (config?.emailAlerts === false) emailNote = 'Email is not set up on this server yet.';
  else if (!subs) emailNote = 'No players have asked for email updates yet. They can opt in when they join.';
  else if (!left) emailNote = 'You have sent today’s 3 emailed announcements for this board. This one will post to the board only.';
  else emailNote = `Replies go to ${replyTo || 'your account email'}. Every email includes an unsubscribe link.`;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(
      () => api(`${base}/announcements`, { method: 'POST', body: { body, email: canEmail && email } }),
      canEmail && email ? `Posted and emailing ${subs} player${subs === 1 ? '' : 's'}` : 'Announcement posted',
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div>
          <h2>📣 Post an announcement</h2>
          <div className="small muted" style={{ marginTop: 4 }}>
            It's pinned at the top of the board for every player{pool.announcement ? ' and replaces the current one' : ''}.
          </div>
        </div>
        <label className="field">
          Message
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value.slice(0, ANNOUNCE_MAX))}
            maxLength={ANNOUNCE_MAX}
            rows={4}
            autoFocus
            placeholder="e.g. Numbers get drawn at 12:45. Venmo me by Saturday night."
          />
          <span className="tiny dim" style={{ justifySelf: 'end' }}>{body.length}/{ANNOUNCE_MAX}</span>
        </label>
        {!body && (
          <div className="quick-picks">
            {suggestions.map((q) => (
              <button type="button" key={q} className="chip" onClick={() => setBody(q)}>{q}</button>
            ))}
          </div>
        )}
        <div className="stack" style={{ gap: 4 }}>
          <label className="check" style={{ opacity: canEmail ? 1 : 0.5 }}>
            <input type="checkbox" checked={canEmail && email} disabled={!canEmail} onChange={(e) => setEmail(e.target.checked)} />
            Also email {subs} player{subs === 1 ? '' : 's'} who asked for updates
          </label>
          <div className="small dim">{emailNote}</div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={busy || !body.trim()}>{busy ? 'Posting…' : 'Post'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function Unsubscribe() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const [state, setState] = useState({ status: 'idle' });
  const k = params.get('k') || '';
  const t = params.get('t') || '';

  // Mail scanners open links, so stopping emails takes a tap rather than happening on load.
  const stop = async () => {
    setState({ status: 'busy' });
    try {
      const r = await api(`/api/pools/${slug}/unsubscribe?k=${encodeURIComponent(k)}&t=${encodeURIComponent(t)}`, { method: 'POST' });
      setState({ status: 'done', pool: r.pool });
    } catch (e) {
      setState({ status: 'error', message: e.message });
    }
  };
  useEffect(() => { document.title = 'Stop board updates | GotSquares'; }, []);

  return (
    <div className="wrap" style={{ maxWidth: 520, paddingTop: 48 }}>
      <div className="card stack" style={{ textAlign: 'center', justifyItems: 'center' }}>
        <img src="/icon.svg" alt="" width="48" height="48" />
        {state.status === 'done' ? (
          <>
            <h1>You're unsubscribed</h1>
            <p className="muted" style={{ margin: 0 }}>
              You won't get commissioner updates from {state.pool || 'this board'} anymore. You can still receive winner emails.
            </p>
            <Link className="btn primary" to={`/p/${slug}`}>Back to the board</Link>
          </>
        ) : state.status === 'busy' ? (
          <Spinner />
        ) : (
          <>
            <h1>Stop board updates?</h1>
            <p className="muted" style={{ margin: 0 }}>
              You'll stop getting announcement emails from the commissioner for this board.
            </p>
            {state.status === 'error' && <div className="error">{state.message}</div>}
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link className="btn ghost" to={`/p/${slug}`}>Keep updates</Link>
              <button className="btn primary" onClick={stop}>Stop updates</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
