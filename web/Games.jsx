import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, money, fmtTime, getProfile, saveProfile } from './lib.js';
import { TYPES, bucket, slotLabel } from '../shared/games.js';

export function Slots({ data: { pool, squares, summary }, selected, mine, onCell, showPaid }) {
  const margin = pool.gameType === 'margin';
  const slots = Array.from({ length: pool.slotCount }, (_, i) => i);
  const byIndex = new Map(squares.map(row => [row.idx, row]));
  if (margin && pool.slotMap) slots.sort((a, b) => pool.slotMap[a] - pool.slotMap[b]);
  const g = pool.game;
  const live = margin && g?.state === 'in' && Number.isFinite(g.home) && Number.isFinite(g.away)
    ? pool.slotMap?.indexOf(bucket(pool.config.range, g.home, g.away)) : null;
  if (!slots.length) return <p>The commissioner is finalizing the player list. Claims will open once it’s ready.</p>;
  return <div className="stack slot-wrap">
    {Number.isInteger(live) && live >= 0 && <div className="success" role="status">
      Live lead · {slotLabel(pool, live)} · {byIndex.get(live)?.name || 'Unclaimed'}
    </div>}
    <div className="small muted">{margin
      ? 'The score difference at each period end wins. Larger leads count toward the end slots.'
      : pool.config.award + ' · The field wins if someone outside the list wins.'}
      {!pool.slotMap && ' Claim a slot first. The draw assigns each slot at random.'}
    </div>
    {!margin && !pool.slotMap && <details className="question"><summary>Eligible players</summary>{pool.config.candidates.join(' · ')} · The field</details>}
    <div className={'slot-grid ' + (margin ? 'margin-grid' : 'player-grid')}>
      {slots.map(i => {
        const row = byIndex.get(i);
        const won = summary.results.some(r => r.winner?.idx === i);
        const current = live === i;
        const active = selected?.has(i) || mine?.has(i);
        return <button key={i} type="button" disabled={!onCell} aria-pressed={!!active}
          className={['slot', row && 'taken', active && 'mine', won && 'won', current && 'holding'].filter(Boolean).join(' ')}
          onClick={() => onCell(i, row)}>
          <b>{slotLabel(pool, i)}</b>
          <span>{row?.name || (pool.drawnAt ? 'Unclaimed' : 'Open')}</span>
          {current && <small>● Live lead</small>}
          {won && <small>Winner</small>}
          {showPaid && row && <small className="money">{row.paid ? 'Paid' : 'Unpaid'}</small>}
        </button>;
      })}
    </div>
  </div>;
}

export function PartyLinks({ pool }) {
  if (!pool.partySlug || pool.party.length < 2) return null;
  return <div className="card stack no-print">
    <div className="spread"><h2>Also at this party</h2><Link className="small" to={'/g/' + pool.partySlug}>All games</Link></div>
    <div className="row">{pool.party.filter(b => b.slug !== pool.slug).map(b =>
      <Link className="btn sm" key={b.slug} to={'/p/' + b.slug}>{TYPES[b.gameType]}</Link>)}</div>
  </div>;
}

export function Party() {
  const { slug } = useParams();
  const [boards, setBoards] = useState(null);
  useEffect(() => {
    let current = true;
    const refresh = () => api('/api/party/' + slug).then(d => current && setBoards(d.boards)).catch(() => current && setBoards([]));
    refresh();
    const timer = setInterval(refresh, 30000);
    return () => { current = false; clearInterval(timer); };
  }, [slug]);
  const first = boards?.[0];
  return <main className="wrap stack party">
    <Link to="/" className="brand"><img src="/icon.svg" alt="" />GotSquares</Link>
    {first ? <>
      <h1>{first.away} @ {first.home}</h1>
      <div className="muted">{first.gameTime && fmtTime(first.gameTime) + ' · '}Choose a game to join or follow</div>
      {boards.map(b => <Link className="card stack" key={b.slug} to={'/p/' + b.slug}>
        <div className="spread"><b>{TYPES[b.gameType]}</b><span className="pill green">{b.status}</span></div>
        <h2>{b.name}</h2>
        <div className="spread"><span className="money">{b.priceCents ? money(b.priceCents) + ' per ' + unit(b) : 'Free'}</span>Open board →</div>
      </Link>)}
    </> : <p>{boards ? 'No active boards here yet.' : 'Loading games…'}</p>}
  </main>;
}

export const unit = pool => pool.gameType === 'props' ? 'entry' : pool.gameType === 'squares' ? 'square' : 'slot';

export const choice = (option, pool) => option === 'Home' ? pool.home.name : option === 'Away' ? pool.away.name : option;
const prompt = q => q.prompt + (q.line == null ? '' : ' · ' + q.line);

export function Leaderboard({ data: { summary, pool }, tv }) {
  const next = summary.questions.find(q => !q.voided && q.answer == null);
  return <section className="card stack standings">
    <div className="spread"><h2>{summary.complete ? 'Final standings' : 'Leaderboard'}</h2>
      <span className="muted">{summary.claimed} {summary.claimed === 1 ? 'entry' : 'entries'}</span></div>
    {!summary.closed && <p>Picks stay private until the sheet locks.</p>}
    {summary.closed && !summary.complete && <span className="small muted">{summary.pending} to grade · Final score breaks ties</span>}
    {summary.leaderboard.slice(0, tv ? 10 : undefined).map(row =>
      <details key={row.idx} className="question">
        <summary><b>#{row.rank} {row.name}</b> · {row.points} pts {row.amount != null && !!pool.priceCents && <b className="money">{money(row.amount)}</b>}</summary>
        {!tv && <div className="stack small">
          {summary.questions.map(q => <div key={q.idx}>{prompt(q)} · {choice(q.options[row.picks[q.idx]], pool)} {q.voided ? '(void)' : q.answer == null ? '' : q.answer === row.picks[q.idx] ? '✓' : '✕'}</div>)}
          <b>Total prediction · {row.tiebreaker}</b>
        </div>}
      </details>)}
    {tv && next && <div>Up next · {prompt(next)}</div>}
  </section>;
}

export function PropEntry({ data, reload, demoSubmit }) {
  const { pool, summary } = data;
  const storage = 'gs-sheet-' + pool.slug;
  const [saved, setSaved] = useState(() => {
    if (demoSubmit) return null;
    try { return JSON.parse(localStorage.getItem(storage)); } catch { return null; }
  });
  const [form, setForm] = useState(() => {
    if (saved) return saved;
    const profile = demoSubmit ? { name: 'You' } : getProfile();
    if (!profile.contact?.includes('@')) profile.contact = '';
    return { ...profile, picks: [], tiebreaker: '' };
  });
  const [edit, setEdit] = useState(!saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (summary.closed) return <Leaderboard data={data} />;
  if (!pool.activated) return null;
  const count = summary.questions.filter(q => form.picks[q.idx] != null).length;
  async function submit(e) {
    e.preventDefault();
    if (count !== summary.questions.length) return setError('Answer every question.');
    setBusy(true);
    const body = { ...form, name: form.name.trim(), revision: pool.config.revision, tiebreaker: Number(form.tiebreaker) };
    try {
      if (demoSubmit) return demoSubmit(body);
      const { token } = await api('/api/pools/' + pool.slug + '/entry', { method: 'POST', body });
      const copy = { ...body, token };
      setSaved(copy);
      setForm(copy);
      setEdit(false);
      setError('');
      saveProfile({ name: body.name, contact: body.contact, updates: body.updates });
      try { localStorage.setItem(storage, JSON.stringify(copy)); }
      catch { setError('Saved. Keep this tab open to edit because device storage is unavailable.'); }
      reload();
    } catch (err) { setError(err.message); reload(); }
    finally { setBusy(false); }
  }
  if (!edit) return <div className="card stack"><h2>Sheet saved for {saved.name}</h2>
    <span>Edit on this device before the sheet locks.</span>{error && <div className="error">{error}</div>}
    <button className="btn" onClick={() => setEdit(true)}>Edit picks</button></div>;
  return <form onSubmit={submit} className="stack picks">
    <div className="card stack">
      <h2>Make your picks</h2>
      <div className="small muted">One entry per player. Picks stay hidden until {pool.gameTime ? fmtTime(pool.gameTime) + ' or an earlier commissioner lock' : 'the commissioner locks the sheet'}. Closest total breaks ties. Remaining ties split the combined prizes. Unfilled places roll into first.</div>
      <label className="field">Your name<input required maxLength={40} readOnly={!!saved} value={form.name || ''} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
      {!demoSubmit && <label className="field">Email for winner alerts (optional)<input type="email" maxLength={80} value={form.contact || ''} onChange={e => setForm({ ...form, contact: e.target.value })} /></label>}
      {form.contact && <label className="check"><input type="checkbox" checked={!!form.updates} onChange={e => setForm({ ...form, updates: e.target.checked })} />Email me board announcements</label>}
    </div>
    {summary.questions.map(q => <section className="card stack" key={q.idx}>
      <div className="spread"><b>{q.idx + 1}. {prompt(q)}</b><span className="small muted">{q.points} pt</span></div>
      <div className="row">{q.options.map((option, i) => <button type="button" key={i} className="btn"
        aria-pressed={form.picks[q.idx] === i} onClick={() => {
          const picks = [...form.picks];
          picks[q.idx] = i;
          setForm({ ...form, picks });
        }}>{choice(option, pool)}</button>)}</div>
    </section>)}
    <label className="field card">Tiebreaker · combined final points
      <input type="number" inputMode="numeric" min="0" max="2000" required value={form.tiebreaker} onChange={e => setForm({ ...form, tiebreaker: e.target.value })} />
    </label>
    {error && <div className="error">{error}</div>}
    <div className="create-bar"><b>{count} of {summary.questions.length} answered</b>
      <button className="btn primary" disabled={busy}>{saved ? 'Update picks' : 'Submit picks'}</button></div>
  </form>;
}

export function Grade({ data, base, run }) {
  const { pool, summary } = data;
  if (pool.gameType === 'mvp') return <div className="card stack">
    <h2>{pool.config.award}</h2>
    {pool.drawnAt ? <label className="field">Select the award winner
      <select value={pool.award || ''} onChange={e => {
        const winner = e.target.value;
        if (winner && window.confirm('Declare ' + winner + ' the winner? This marks the board final.')) {
          run(() => api(base + '/award', { method: 'POST', body: { winner } }), 'Winner saved');
        }
      }}>
        <option value="">Waiting for the award</option>
        {[...pool.config.candidates, 'The field'].map(n => <option key={n}>{n}</option>)}
      </select></label> : 'Draw slots before marking a winner.'}
  </div>;
  if (!summary.closed) return <div className="card">Lock picks before grading.</div>;
  return <div className="card stack">
    <h2>Grade answers</h2>
    <div className="muted small">Enter scores below for automatic answers. Void a question to remove it for everyone.</div>
    {summary.questions.map(q => {
      const grade = (answer, voided) => run(() => api(base + '/grade', { method: 'POST', body: { idx: q.idx, answer, voided } }), 'Grade saved');
      return <div key={q.idx} className="question stack">
        <b>{prompt(q)}</b>
        <div className="row">
          {!q.voided && (q.kind === 'manual' ? q.options.map((option, i) =>
            <button key={i} className="btn" aria-pressed={i === q.answer} onClick={() => grade(i, false)}>{choice(option, pool)}</button>)
            : <span>{q.answer == null ? 'Waiting on score' : choice(q.options[q.answer], pool)}</span>)}
          <button className="btn sm ghost" onClick={() => grade(null, !q.voided)}>{q.voided ? 'Restore' : 'Void'}</button>
        </div>
      </div>;
    })}
  </div>;
}
