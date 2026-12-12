import { Leaderboard, Grade, unit } from '../Games.jsx';
import { EditGame } from '../GameSetup.jsx';
import { TYPES, prizes, slotLabel } from '../../shared/games.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, usePool, money, fmtTime, shareUrl, PERIOD_SHORT } from '../lib.js';
import { Board, Matchup, Results, StatusPill, Modal, Toast, Spinner, Legend, DrawTimestamp, DrawVerification } from '../components.jsx';
import { TopBar } from './Home.jsx';

import { PERIOD_LABELS, SCORING_FORMATS, periodsFor } from '../../shared/scoring.js';
import BulkAdd from './BulkAdd.jsx';
import { AnnouncementCard, AnnounceModal } from '../announcements.jsx';

export default function ManagePool({ config, refresh }) {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const confirmed = useRef(false);
  const nav = useNavigate();
  const { data, error, reload } = usePool(`/api/admin/pools/${slug}`, slug);
  const [tab, setTab] = useState('board');
  const [cell, setCell] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [announceOpen, setAnnounceOpen] = useState(false);
  const [toast, setToast] = useState('');
  const clearToast = useCallback(() => setToast(''), []);
  const [paying, setPaying] = useState(false);

  // Returning from Stripe Checkout.
  useEffect(() => {
    const sid = params.get('checkout');
    if (!sid || confirmed.current) return;
    confirmed.current = true;
    setParams({}, { replace: true });
    if (sid === 'cancelled') {
      setToast('Checkout cancelled. Your board is saved.');
      return;
    }
    api(`/api/admin/pools/${slug}/checkout/confirm`, { method: 'POST', body: { sessionId: sid } })
      .then(() => {
        setToast('Board activated. Share away!');
        reload();
        refresh?.();
      })
      .catch((e) => setToast(e.message));
  }, [params, setParams, slug, reload, refresh]);

  const run = useCallback(
    async (fn, okMsg) => {
      try {
        await fn();
        if (okMsg) setToast(okMsg);
        await reload();
        return true;
      } catch (e) {
        setToast(e.message);
        return false;
      }
    },
    [reload],
  );

  if (error?.status === 404) {
    return (
      <div className="wrap empty-state">
        <h1>Pool not found</h1>
        <Link className="btn" to="/">Back to pools</Link>
      </div>
    );
  }
  if (!data) return <Spinner />;
  const { pool, summary, players } = data;
  const drawn = !!pool.drawnAt;
  const props = pool.gameType === 'props';
  const drawLabel = pool.gameType === 'squares' ? 'Lock & Draw Numbers' : 'Lock & Draw Slots';
  const outstanding = summary.pot - summary.collected;
  const base = `/api/admin/pools/${slug}`;

  const setStatus = (status, msg) => run(() => api(`${base}/status`, { method: 'POST', body: { status } }), msg);
  const draw = () =>
    setConfirm({
      title: 'Lock the board and draw?',
      body: `This closes claims and locks ownership, price and payouts. You can still record payments. ${summary.claimed < pool.slotCount ? `${pool.slotCount - summary.claimed} spots are still open. ` : ''}You can only reset before play or scoring starts.`,
      cta: drawLabel,
      tone: 'gold',
      action: () => run(() => api(`${base}/draw`, { method: 'POST' }), 'Draw complete'),
    });

  let primary = null;
  if (props && pool.status === 'open') {
    primary = <button className="btn gold" onClick={() => setConfirm({
      title: 'Lock all picks?', body: 'Everyone will see the entries. This closes editing permanently.',
      cta: 'Lock picks', action: () => setStatus('locked', 'Picks locked'),
    })}>Lock picks</button>;
  } else if (pool.gameType === 'mvp' && !pool.slotCount) {
    primary = <button className="btn primary" onClick={() => setTab('settings')}>Finish player list</button>;
  } else if (pool.status === 'open') {
    primary = (
      <>
        <button className="btn gold" onClick={draw}>{drawLabel}</button>
        <button className="btn" onClick={() => setStatus('locked', 'Claims paused. Numbers have not been drawn.')}>Pause Claims</button>
      </>
    );
  } else if (pool.status === 'locked' && !drawn && !props) {
    primary = (
      <>
        <button className="btn" onClick={() => setStatus('open', 'Board reopened')}>Resume Claims</button>
        <button className="btn gold" onClick={draw}>{drawLabel}</button>
      </>
    );
  } else if (pool.status === 'locked' || pool.status === 'live') {
    primary = (
      <>
        {pool.espnEventId && <button className="btn" onClick={() => run(() => api(`${base}/sync`, { method: 'POST' }), 'Scores synced')}>Sync scores</button>}
        {pool.status === 'locked' && !pool.espnEventId && <button className="btn" onClick={() => setStatus('live', 'Game is live')}>Mark live</button>}
        <button className="btn" onClick={() => setConfirm({ title: 'Mark the game final?', body: 'Players will see the pool as finished.', cta: 'Mark final', action: () => setStatus('final', 'Marked final') })}>Mark final</button>
      </>
    );
  }

  return (
    <>
      <TopBar
        right={
          <>
            <button className="btn ghost sm" onClick={() => nav('/')}>All pools</button>
            <button className="btn sm" onClick={() => setShareOpen(true)}>Share</button>
          </>
        }
      />
      <div className={`wrap stack${pool.priceCents ? '' : ' free-board'}`}>
        <div className="card stack">
          <div className="spread">
            <div className="stack" style={{ gap: 4 }}>
              <div className="row">
                <StatusPill status={!pool.activated ? 'pending' : pool.status} />
                {pool.gameTime && <span className="small muted">{fmtTime(pool.gameTime)}</span>}
                {pool.espnEventId ? <span className="pill gray">{pool.game?.state === 'post' ? 'Scored live' : 'Live scoring on'}</span> : <span className="pill gray">Manual scoring</span>}
              </div>
              <h1>{pool.name}</h1>
            </div>
            <div className="row no-print">
              {pool.activated ? primary : null}
              <button className="btn" onClick={() => setAnnounceOpen(true)}>📣 Announce</button>
              <Link className="btn" to={`/admin/new?rematch=${encodeURIComponent(slug)}`}>Rematch</Link>
            </div>
          </div>
          {pool.activated && pool.status === 'locked' && !drawn && !props && (
            <div className="small muted">Claims are paused. Select {drawLabel} to start picking winners.</div>
          )}
          {pool.activated && pool.status === 'open' && pool.autoDraw && !!pool.slotCount && !drawn && (
            <div className="small muted">The draw starts when all {pool.slotCount} {unit(pool)}s are claimed, or at kickoff if any are claimed.</div>
          )}
          <Matchup pool={pool} compact />
          <div className="spread no-print">
            <b className="small muted">{TYPES[pool.gameType]}</b>
            <div className="row">
              {pool.partySlug && <Link className="btn sm" to={'/g/' + pool.partySlug}>Party page</Link>}
              <Link className="btn sm" to={'/admin/new?party=' + slug}>+ Add another game for this party</Link>
            </div>
          </div>
        </div>

        {pool.announcement && (
          <AnnouncementCard
            announcement={pool.announcement}
            actions={
              <>
                <span className="small dim">
                  Pinned for players
                  {(() => {
                    const h = data.announcements?.history?.find((x) => x.id === pool.announcement.id);
                    return h?.emailed ? ` · emailed to ${h.emailed}` : '';
                  })()}
                </span>
                <span className="announcement-buttons">
                  <button className="btn sm" onClick={() => setAnnounceOpen(true)}>Replace</button>
                  <button className="btn ghost sm" onClick={() => run(() => api(`${base}/announcements`, { method: 'DELETE' }), 'Announcement removed')}>Remove</button>
                </span>
              </>
            }
          />
        )}

        {!pool.activated && (
          <div className="card activate">
            <div>
              <h2>Activate this board</h2>
              <div className="small muted" style={{ marginTop: 4 }}>
                Set everything up first. Players can open the link, but they can't join until the board is active.
                {config?.billing?.testMode ? ' (Stripe test mode: use card 4242 4242 4242 4242.)' : ''}{' '}
                Unused boards can be refunded within 14 days (<Link to="/refunds">refund policy</Link>).
              </div>
            </div>
            <button
              className="btn gold"
              disabled={paying}
              onClick={async () => {
                setPaying(true);
                try {
                  const r = await api(`/api/admin/pools/${slug}/checkout`, { method: 'POST' });
                  window.location.href = r.url;
                } catch (e) {
                  setToast(e.message);
                  setPaying(false);
                }
              }}
            >
              {paying ? 'Opening checkout…' : `Activate for ${money(config?.billing?.priceCents || 0)}`}
            </button>
          </div>
        )}

        <div className="stats">
          <div className="stat">
            <div className="k">{props ? "Entries" : "Claimed"}</div>
            <div className="v num">{summary.claimed}{!props && <span className="dim" style={{ fontSize: 15 }}>/{pool.slotCount}</span>}</div>
            {!!pool.slotCount && <div className="progress"><div style={{ width: `${summary.claimed * 100 / pool.slotCount}%` }} /></div>}
          </div>
          <div className="stat money"><div className="k">Pot</div><div className="v num">{money(summary.pot)}</div></div>
          <div className="stat money"><div className="k">Collected</div><div className="v num" style={{ color: 'var(--green)' }}>{money(summary.collected)}</div></div>
          <div className="stat money"><div className="k">Outstanding</div><div className="v num" style={{ color: outstanding ? 'var(--gold)' : undefined }}>{money(outstanding)}</div></div>
        </div>

        <div>
          <div className="tabs no-print">
            {[
              ['board', 'Board'],
              ['players', `Players (${players.length})`],
              ['scores', <>Scores &amp; <span className="money">payouts</span><span className="record-only">winners</span></>],
              ['settings', 'Settings'],
              ['activity', 'Activity'],
            ].map(([k, l]) => (
              <button key={k} className={`tab ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{l}</button>
            ))}
          </div>

          {tab === 'board' && props && <>
            <Leaderboard data={data} />
            <div className="card stack">
              {summary.questions.map(q => <div key={q.idx}>{q.idx + 1}. {q.prompt} {q.line ?? ''} · {q.options.join(' / ')} · {q.points} pt</div>)}
            </div>
          </>}
          {tab === 'board' && !props && (
            <div className="card">
              <div className="print-only" style={{ marginBottom: 12 }}>
                <h2>{pool.name}</h2>
                <div>{pool.away.name} vs {pool.home.name} · {pool.priceCents ? `${money(pool.priceCents)} per ${unit(pool)}` : ''}</div>
              </div>
              <div className="card-title no-print">
                <h2>Board</h2>
                <span className="small muted">{drawn ? <>Ownership is locked.<span className="money"> Tap a claimed spot to record payment.</span></> : <>Tap a spot to assign or edit it<span className="money">, or to mark it paid</span></>}</span>
              </div>
              <Board data={data} mode="admin" showPaid onCell={(idx, sq) => drawn && !sq ? setToast('Ownership is locked after the draw') : setCell({ idx, sq })} />
              <DrawTimestamp drawnAt={pool.drawnAt} />
              <DrawVerification pool={pool} inline />
              {pool.gameType === 'squares' && <div className="no-print"><Legend admin /></div>}
              <div className="print-only" style={{ marginTop: 12 }}>
                {summary.results.filter((r) => !r.merged).map((r) => `${r.label}: ${r.pct}%`).join('   ·   ')}
              </div>
            </div>
          )}

          {tab === 'players' && <PlayersTab data={data} base={base} run={run} onBulkAdd={() => setBulkOpen(true)} />}
          {tab === 'scores' && <ScoresTab data={data} base={base} run={run} setConfirm={setConfirm} />}
          {tab === 'settings' && <SettingsTab data={data} config={config} base={base} run={run} setConfirm={setConfirm} onDeleted={() => nav('/')} />}
          {tab === 'activity' && <ActivityTab data={data} />}
        </div>
      </div>

      {bulkOpen && (
        <BulkAdd
          data={data}
          base={base}
          reload={reload}
          onClose={() => setBulkOpen(false)}
          onDone={(count) => {
            setBulkOpen(false);
            setToast(`${count} square${count === 1 ? '' : 's'} assigned`);
          }}
        />
      )}
      {announceOpen && <AnnounceModal data={data} base={base} run={run} config={config} onClose={() => setAnnounceOpen(false)} />}
      {cell && <CellModal cell={cell} data={data} base={base} run={run} onClose={() => setCell(null)} />}
      {shareOpen && <ShareModal pool={pool} onClose={() => setShareOpen(false)} onToast={setToast} onPrint={() => { setShareOpen(false); setTab('board'); setTimeout(() => window.print(), 250); }} />}
      {confirm && (
        <Modal onClose={() => setConfirm(null)}>
          <h2>{confirm.title}</h2>
          <p className="muted" style={{ margin: 0 }}>{confirm.body}</p>
          {confirm.typeToConfirm && <ConfirmInput word={confirm.typeToConfirm} onChange={(ok) => setConfirm({ ...confirm, ok })} />}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn ghost" onClick={() => setConfirm(null)}>Cancel</button>
            <button
              className={`btn ${confirm.tone === 'danger' ? 'danger' : confirm.tone === 'gold' ? 'gold' : 'primary'}`}
              disabled={confirm.typeToConfirm && !confirm.ok}
              onClick={async () => {
                const c = confirm;
                setConfirm(null);
                await c.action();
              }}
            >
              {confirm.cta}
            </button>
          </div>
        </Modal>
      )}
      <Toast text={toast} onDone={clearToast} />
    </>
  );
}

function ConfirmInput({ word, onChange }) {
  return (
    <label className="field">
      Type <b style={{ color: 'var(--text)' }}>{word}</b> to confirm
      <input onChange={(e) => onChange(e.target.value.trim().toLowerCase() === word.toLowerCase())} autoFocus />
    </label>
  );
}

function CellModal({ cell, data, base, run, onClose }) {
  const { pool, players } = data;
  const sq = cell.sq;
  const locked = !!pool.drawnAt;
  const [name, setName] = useState(sq?.name || '');
  const [contact, setContact] = useState(sq?.contact || '');
  const [paid, setPaid] = useState(sq?.paid || false);
  const r = Math.floor(cell.idx / 10);
  const c = cell.idx % 10;
  const nums = pool.gameType !== 'squares' ? slotLabel(pool, cell.idx) : pool.rowDigits ? `${pool.away.abbr} ${pool.colDigits[c]} · ${pool.home.abbr} ${pool.rowDigits[r]}` : `Row ${r + 1}, column ${c + 1}`;
  const pickPlayer = (v) => {
    setName(v);
    const matches = players.filter((x) => x.name === v);
    if (matches.length === 1 && !contact) setContact(matches[0].contact || '');
  };
  const save = async (e) => {
    e.preventDefault();
    const paymentOnly = sq && sq.name === name && sq.contact === contact;
    const method = paymentOnly ? 'PATCH' : 'PUT';
    if (await run(() => api(`${base}/squares/${cell.idx}`, { method, body: { name, contact, paid } }), sq ? 'Updated' : 'Assigned')) onClose();
  };
  return (
    <Modal onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <div>
          <div className="tiny muted" style={{ fontWeight: 800, letterSpacing: '0.08em' }}>{unit(pool).toUpperCase()} {cell.idx}</div>
          <h2>{nums}</h2>
          {sq?.claimedAt && <div className="small dim">Claimed {fmtTime(sq.claimedAt)}</div>}
        </div>
        <label className="field">
          Player name
          <input disabled={locked} list="players-list" value={name} onChange={(e) => pickPlayer(e.target.value)} maxLength={40} required autoFocus={!sq} />
          <datalist id="players-list">{players.map((p) => <option key={JSON.stringify([p.key, p.contact])} value={p.name} />)}</datalist>
        </label>
        <label className="field">
          Contact
          <input disabled={locked} value={contact} onChange={(e) => setContact(e.target.value)} maxLength={80} placeholder="Phone or email" />
        </label>
        <label className="check">
          <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
          Paid {pool.priceCents ? `(${money(pool.priceCents)})` : ''}
        </label>
        <div className="spread">
          {sq && !locked ? (
            <button type="button" className="btn danger sm" onClick={async () => (await run(() => api(`${base}/squares/${cell.idx}`, { method: 'DELETE' }), 'Cleared')) && onClose()}>
              Clear {unit(pool)}
            </button>
          ) : <span />}
          <div className="row">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button className="btn primary" disabled={!name.trim()}>Save</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function PlayersTab({ data, base, run, onBulkAdd }) {
  const { pool, players, squares } = data;
  const [q, setQ] = useState('');
  const list = useMemo(() => players.filter((p) => p.name.toLowerCase().includes(q.toLowerCase())), [players, q]);
  const unpaidCount = squares.filter((s) => !s.paid).length;
  const canBulkAdd = pool.status === 'open' && squares.length < pool.slotCount;
  if (!players.length) {
    return (
      <div className="card empty-state">
        <h2>No players yet</h2>
        <p className="muted" style={{ margin: 0 }}>Share the link or add names yourself.</p>
        {canBulkAdd && <button className="btn primary" onClick={onBulkAdd}>Bulk add players</button>}
      </div>
    );
  }
  return (
    <div className="card stack">
      <div className="spread">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players" style={{ maxWidth: 280 }} />
        <div className="row">
          <span className="small muted money">{unpaidCount} unpaid spot{unpaidCount === 1 ? '' : 's'}</span>
          {canBulkAdd && <button className="btn" onClick={onBulkAdd}>Bulk add players</button>}
        </div>
      </div>
      <div className="table-scroll player-payments">
        <table>
          <thead>
            <tr><th>Player</th><th>Contact</th><th>Spots</th><th className="money">Owes</th><th className="money">Status</th><th className="money" /></tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const owes = (p.squares - p.paid) * pool.priceCents;
              const allPaid = p.paid === p.squares;
              return (
                <tr key={JSON.stringify([p.key, p.contact])}>
                  <td style={{ fontWeight: 700 }}>{p.name}</td>
                  <td className="small muted">{p.contact || '—'}</td>
                  <td className="num" data-label="Spots">{p.squares}</td>
                  <td className="num money" data-label="Owes">{owes ? money(owes) : '—'}</td>
                  <td className="money">
                    {allPaid ? <span className="pill green">Paid</span> : p.paid ? <span className="pill gold">{p.paid}/{p.squares} paid</span> : <span className="pill red">Unpaid</span>}
                  </td>
                  <td className="money" style={{ textAlign: 'right' }}>
                    <button className="btn sm" onClick={() => run(() => api(`${base}/players/paid`, { method: 'POST', body: { key: p.key, contact: p.contact, paid: !allPaid } }), allPaid ? `${p.name} marked unpaid` : `${p.name} marked paid`)}>
                      {allPaid ? 'Mark unpaid' : 'Mark all paid'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ScoreRow({ result: r, pool, base, run, setConfirm }) {
  const { period } = r;
  const [away, setAway] = useState(r.score ? String(r.score.away) : '');
  const [home, setHome] = useState(r.score ? String(r.score.home) : '');
  const changeScore = (clear) => {
    const action = () => run(() => api(`${base}/scores/${period}`, {
      method: clear ? 'DELETE' : 'PUT', body: { away, home, previous: r.score },
    }), `${PERIOD_SHORT[period]} ${clear ? 'cleared' : 'saved'}`);
    if (!r.score) return action();
    setConfirm({
      title: `${clear ? 'Clear' : 'Correct'} the ${r.label} score?`,
      body: `Current score ${r.score.away}–${r.score.home}. ${clear ? 'This removes the score.' : `New score ${away}–${home}.`} This can change the winner and will appear in Activity.`,
      cta: clear ? 'Clear score' : 'Confirm correction',
      action,
    });
  };
  const dirty = away !== (r.score ? String(r.score.away) : '') || home !== (r.score ? String(r.score.home) : '');
  return (
    <tr>
      <td>
        <div style={{ fontWeight: 700 }}>{r.label}</div>
        <div className="tiny muted money">{r.pct}% · {money(r.amount)}</div>
      </td>
      <td data-label={pool.away.abbr}><input aria-label={`${r.label} ${pool.away.abbr}`} className="num score-input" inputMode="numeric" value={away} onChange={(e) => setAway(e.target.value.replace(/\D/g, ''))} placeholder={pool.away.abbr} /></td>
      <td data-label={pool.home.abbr}><input aria-label={`${r.label} ${pool.home.abbr}`} className="num score-input" inputMode="numeric" value={home} onChange={(e) => setHome(e.target.value.replace(/\D/g, ''))} placeholder={pool.home.abbr} /></td>
      <td>
        {r.winner ? (
          <div>
            <div className="score-winner" style={{ fontWeight: 700, color: 'var(--gold)' }}>{r.winner.name || 'Unclaimed'}</div>
            <div className="tiny muted">{unit(pool)} {r.winner.idx} · {r.score.source === 'manual' ? 'manual' : 'live'}</div>
          </div>
        ) : pool.gameType === 'props' ? <span>{r.score ? 'Recorded' : 'Pending'}</span> : r.merged ? <span className="small muted">Included in final</span> : r.pending ? <span className="muted small">Confirming score…</span> : !r.pct ? <span className="muted small">Not scored</span> : r.score ? <span className="muted small">Draw numbers first</span> : <span className="dim small">—</span>}
      </td>
      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
        <button className="btn sm primary" disabled={!dirty || away === '' || home === ''} onClick={() => changeScore(false)}>Save</button>{' '}
        {r.score && <button className="btn sm ghost" onClick={() => changeScore(true)}>Clear</button>}
      </td>
    </tr>
  );
}

function ScoresTab({ data, base, run, setConfirm }) {
  const { pool, summary } = data;
  const props = pool.gameType === 'props';
  const scoreRows = props ? pool.scorePeriods.map(period => ({
    period, label: PERIOD_LABELS[period], score: pool.scores.find(row => row.period === period),
  })) : summary.results;
  return (
    <div className="stack">
      <div className="card">
        <div className="card-title"><h2><span className="money">Payouts</span><span className="record-only">Winners</span></h2><span className="small muted money">{money(summary.pot)} pot from {summary.claimed} {summary.claimed === 1 ? "spot" : "spots"}</span>{!pool.priceCents && <span className="small muted">🏆 Winners get bragging rights</span>}</div>
        {props && !summary.complete ? <div className="small muted">1st {pool.payouts.place1}% · 2nd {pool.payouts.place2}% · 3rd {pool.payouts.place3}%</div> :
          <Results summary={summary} pool={pool} />}
      </div>
      {prizes[pool.gameType] && <Grade data={data} base={base} run={run} />}
      {pool.gameType !== 'mvp' && (!props || summary.closed) && <div className="card stack">
        <div className="spread">
          <div>
            <h2>Scores</h2>
            <div className="small muted" style={{ marginTop: 4 }}>
              Cumulative score at the end of each period. {pool.espnEventId ? 'Live scores fill in automatically; anything you enter manually takes priority.' : 'Enter these as the game goes.'}
              {pool.scoringFormat === 'overtime' && ' Record the end-of-regulation score as well as the final. In regulation games, the regulation share goes to the final winner.'}
            </div>
          </div>
          {pool.espnEventId && <button className="btn sm" onClick={() => run(() => api(`${base}/sync`, { method: 'POST' }), 'Scores synced')}>Sync now</button>}
        </div>
        {!pool.drawnAt && !props && <div className="success" style={{ background: '#221a03', borderColor: '#6b4f00', color: '#fde68a' }}>Numbers haven't been drawn yet, so winners can't be calculated.</div>}
        <div className="table-scroll score-editor">
          <table>
            <thead><tr><th>Period</th><th>{pool.away.abbr}</th><th>{pool.home.abbr}</th><th>Winner</th><th /></tr></thead>
            <tbody>
              {scoreRows.map((result) => (
                <ScoreRow
                  key={`${result.period}-${result.score?.away}-${result.score?.home}`}
                  result={result} pool={pool} base={base} run={run} setConfirm={setConfirm}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>}
    </div>
  );
}

function SettingsTab({ data, config, base, run, setConfirm, onDeleted }) {
  const { pool } = data;
  const props = pool.gameType === 'props';
  const frozen = !!pool.drawnAt || (props && (pool.configLocked || pool.status !== 'open'));
  const [f, setF] = useState({
    name: pool.name,
    price: String(pool.priceCents / 100),
    maxPerPlayer: pool.maxPerPlayer ? String(pool.maxPerPlayer) : '',
    payouts: { ...pool.payouts },
    paymentInfo: pool.paymentInfo,
    notes: pool.notes,
    autoDraw: !!pool.autoDraw,
    emailWinners: pool.emailWinners !== false,
  });
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const periods = pool.periods || periodsFor(pool.league, pool.scoringFormat);
  const total = periods.reduce((a, p) => a + (Number(f.payouts[p]) || 0), 0);
  const save = (e) => {
    e.preventDefault();
    run(
      () => api(base, {
        method: 'PATCH',
        body: {
          name: f.name,
          priceCents: Math.round(parseFloat(f.price || '0') * 100),
          maxPerPlayer: parseInt(f.maxPerPlayer || '0', 10),
          payouts: f.payouts,
          paymentInfo: f.paymentInfo,
          notes: f.notes,
          autoDraw: f.autoDraw,
          emailWinners: f.emailWinners,
        },
      }),
      'Settings saved',
    );
  };
  return (
    <div className="stack">
      <EditGame data={data} base={base} run={run} config={config} />
      <form className="card stack" onSubmit={save}>
        <h2>Pool settings</h2>
        {pool.drawnAt && <div className="small muted">The draw locked price and payouts. You can still update your notes and record payments.</div>}
        <label className="field">Name<input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={80} /></label>
        <div className="grid2">
          <label className="field">Price per {unit(pool)} ($)<input type="number" min="0" step="0.01" disabled={frozen} value={f.price} onChange={(e) => set('price', e.target.value)} /></label>
          {!props && <label className="field">Max per player (blank = no limit)<input type="number" min="0" max={pool.slotCount || 31} value={f.maxPerPlayer} onChange={(e) => set('maxPerPlayer', e.target.value)} /></label>}
        </div>
        <div className="spread"><span className="small muted" style={{ fontWeight: 600 }}>Payouts (% of pot)</span><span className="small num muted">Total {total}%</span></div>
        {!prizes[pool.gameType] && <div className="small muted">Scoring format: {SCORING_FORMATS[pool.scoringFormat] || SCORING_FORMATS.standard}</div>}
        <div className={`grid2 grid4 payout-fields${periods.length === 5 ? ' overtime' : periods.length === 2 ? ' halves' : ''}`}>
          {periods.map((p) => (
            <label key={p} className="field">{PERIOD_LABELS[p]}<input type="number" min="0" max="100" disabled={frozen} value={f.payouts[p] ?? 0} onChange={(e) => set('payouts', { ...f.payouts, [p]: Number(e.target.value) })} /></label>
          ))}
        </div>
        <label className="field">How to pay<textarea value={f.paymentInfo} onChange={(e) => set('paymentInfo', e.target.value)} maxLength={500} /></label>
        <label className="field">Rules & notes<textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={1000} /></label>
        {!pool.drawnAt && !props && (
          <label className="check">
            <input type="checkbox" checked={f.autoDraw} onChange={(e) => set('autoDraw', e.target.checked)} />
            Draw automatically when all spots are claimed or at kickoff
          </label>
        )}
        <div className="stack" style={{ gap: 4 }}>
          <label className="check">
            <input type="checkbox" checked={f.emailWinners} onChange={(e) => set('emailWinners', e.target.checked)} />
            Email players when they win
          </label>
          <div className="small dim">
            {config?.emailAlerts === false
              ? 'Email is not set up on this server yet, so no emails go out.'
              : 'Only players who left an email address when they claimed get one.'}
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" disabled={total > 100}>Save settings</button></div>
      </form>

      <div className="card stack" style={{ borderColor: '#5b2330' }}>
        <h2>Danger zone</h2>
        {pool.canResetDraw && (
          <div className="spread">
            <div className="small muted">Reset the number draw. Only works before any scores are recorded, and the old draw stays in the activity log.</div>
            <button className="btn danger sm" onClick={() => setConfirm({ title: 'Reset the draw?', body: 'The previous draw stays in Activity. Claims will be paused and automatic drawing turned off.', cta: 'Reset draw', typeToConfirm: 'reset', tone: 'danger', action: () => run(() => api(`${base}/reset-draw`, { method: 'POST', body: { confirm: pool.drawSeed } }), 'Draw reset') })}>Reset draw</button>
          </div>
        )}
        <div className="spread">
          <div className="small muted">Delete this pool and every square, score and log entry in it.</div>
          <button
            className="btn danger sm"
            onClick={() => setConfirm({
              title: 'Delete this pool?',
              body: 'This permanently removes the pool. Players with the link will see "not found."',
              cta: 'Delete pool',
              tone: 'danger',
              typeToConfirm: 'delete',
              action: async () => (await run(() => api(base, { method: 'DELETE' }))) && onDeleted(),
            })}
          >
            Delete pool
          </button>
        </div>
      </div>
    </div>
  );
}

function describe(a) {
  const d = a.detail || {};
  const sq = (n) => `square ${n}`;
  switch (a.action) {
    case 'save_entry': return 'Saved picks';
    case 'entry_paid': return d.player + ' paid';
    case 'entry_unpaid': return d.player + ' marked unpaid';
    case 'award': return 'Awarded to ' + d.winner + (d.previous ? ' (previously ' + d.previous + ')' : '');
    case 'grade': return 'Question ' + (d.idx + 1) + (d.voided ? ' voided' : d.answer == null ? ' restored' : ' · choice ' + (d.answer + 1));
    case 'update_game': return 'Updated game settings';
    case 'attach_game': return 'Linked scheduled game';
    case 'create_pool': return 'Created the pool';
    case 'claim': return `Claimed ${d.squares?.length} square${d.squares?.length > 1 ? 's' : ''} (${d.squares?.join(', ')})`;
    case 'release': return `Released ${sq(d.square)}`;
    case 'assign_square': return `Assigned ${sq(d.square)} to ${d.to}`;
    case 'reassign_square': return d.from === d.to ? `Edited ${sq(d.square)} (${d.to})` : `Reassigned ${sq(d.square)} from ${d.from} to ${d.to}`;
    case 'clear_square': return `Cleared ${sq(d.square)} (was ${d.player})`;
    case 'mark_paid': return `Marked ${sq(d.square)} paid (${d.player})`;
    case 'mark_unpaid': return `Marked ${sq(d.square)} unpaid (${d.player})`;
    case 'mark_player_paid': return `Marked all of ${d.player}'s squares paid`;
    case 'mark_player_unpaid': return `Marked all of ${d.player}'s squares unpaid`;
    case 'status': return `Status changed ${d.from} → ${d.to}`;
    case 'draw_numbers': return d.slots ? 'Drew slots · ' + d.slots.join(', ') : `Drew numbers · top ${d.cols?.join(' ')} · side ${d.rows?.join(' ')}`;
    case 'reset_draw': return d.previous?.slots ? 'Reset draw · ' + d.previous.slots.join(', ') : `Reset the draw (was top ${d.previous?.cols?.join(' ')} · side ${d.previous?.rows?.join(' ')})`;
    case 'score_manual': return `${d.previous ? `Corrected ${d.previous.away}–${d.previous.home} to` : 'Entered'} ${PERIOD_LABELS[d.period] || d.period} score ${d.away}–${d.home}`;
    case 'score_auto': return `${PERIOD_LABELS[d.period] || d.period} score ${d.away}–${d.home}`;
    case 'score_cleared': return `Cleared ${PERIOD_LABELS[d.period] || d.period} score${d.previous ? ` (${d.previous.away}–${d.previous.home})` : ''}`;
    case 'update_settings': return 'Updated settings';
    case 'assign_bulk': return `Bulk assigned ${d.squares?.length || 0} squares`;
    case 'activated': return 'Board activated (payment received)';
    case 'winner_email': return `Emailed ${d.player} about winning ${PERIOD_LABELS[d.period] || d.period}`;
    case 'reminder_email': return d.entries != null ? 'Entry reminder sent' : `Emailed you a reminder (${d.open} spots open)`;
    case 'announcement': return `Posted an announcement${d.email ? ' and started emailing it' : ''}`;
    case 'announcement_email': return `Emailed the announcement to ${d.sent} of ${d.total} player${d.total === 1 ? '' : 's'}`;
    case 'announcement_cleared': return 'Removed the announcement';
    case 'unsubscribe': return `${d.player} stopped announcement emails`;
    default: return a.action;
  }
}

function ActivityTab({ data }) {
  const { audit, pool } = data;
  return (
    <div className="stack">
      <DrawVerification pool={pool} />
      <div className="card">
        <div className="audit">
          {audit.map((a, i) => (
            <div key={i} className="audit-row">
              <div className="muted">{fmtTime(a.at)}</div>
              <div><b>{a.actor}</b> <span className="muted">·</span> {describe(a)}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ShareModal({ pool, onClose, onToast, onPrint }) {
  const [party, setParty] = useState(!!pool.partySlug);
  const url = party ? window.location.origin + '/g/' + pool.partySlug : shareUrl(pool.slug);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      onToast('Link copied');
    } catch {
      window.prompt('Copy this link', url);
    }
  };
  return (
    <Modal onClose={onClose}>
      <h2>{party ? 'Share all party games' : 'Share this pool'}</h2>
      {pool.partySlug && <label className="check"><input type="checkbox" checked={party} onChange={e => setParty(e.target.checked)} />One link for all active games</label>}
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input readOnly value={url} onFocus={(e) => e.target.select()} />
        <button className="btn primary" onClick={copy}>Copy</button>
      </div>
      <div style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
        <div className="qr"><img src={`/api/pools/${pool.slug}/qr.svg${party ? '?party=1' : ''}`} alt="QR code for the pool link" /></div>
        <div className="small muted">Players scan to join. No app or account needed.</div>
      </div>
      <div className="row">
        {navigator.share && <button className="btn" onClick={() => navigator.share({ title: pool.name, url }).catch(() => {})}>Send…</button>}
        <a className="btn" href={`/p/${pool.slug}`} target="_blank" rel="noreferrer">Player view</a>
        <a className="btn" href={`/p/${pool.slug}/tv`} target="_blank" rel="noreferrer">TV mode</a>
        <button className="btn" onClick={onPrint}>Print board</button>
      </div>
    </Modal>
  );
}
