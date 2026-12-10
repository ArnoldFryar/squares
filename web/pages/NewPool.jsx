import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, fmtTime, money } from '../lib.js';
import { TopBar } from './Home.jsx';

const PRESETS = {
  standard: { label: 'Standard 20/20/20/40', payouts: { q1: 20, q2: 20, q3: 20, final: 40 } },
  even: { label: 'Even 25 each', payouts: { q1: 25, q2: 25, q3: 25, final: 25 } },
  halfFinal: { label: 'Half & Final 50/50', payouts: { q1: 0, q2: 50, q3: 0, final: 50 } },
  final: { label: 'Final only', payouts: { q1: 0, q2: 0, q3: 0, final: 100 } },
};
const PERIOD_NAMES = { q1: 'End of Q1', q2: 'Halftime', q3: 'End of Q3', final: 'Final' };

export default function NewPool({ config, refresh }) {
  const { leagues, liveScores, billing: bill = {}, user } = config;
  const nav = useNavigate();
  const [league, setLeague] = useState('nfl');
  const [games, setGames] = useState(null);
  const [gamesErr, setGamesErr] = useState('');
  const [manual, setManual] = useState(!liveScores);
  const [game, setGame] = useState(null);
  const [date, setDate] = useState('');
  const [q, setQ] = useState('');
  const [form, setForm] = useState({
    name: '',
    price: '10',
    maxPerPlayer: '',
    payouts: PRESETS.standard.payouts,
    paymentInfo: '',
    notes: '',
    homeName: '', homeAbbr: '', awayName: '', awayAbbr: '', gameTime: '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (manual) return;
    setGames(null);
    setGamesErr('');
    const dates = date ? date.replaceAll('-', '') : '';
    api(`/api/admin/games?league=${league}${dates ? `&dates=${dates}` : ''}`)
      .then((d) => setGames(d.games))
      .catch((e) => {
        setGames([]);
        setGamesErr(e.message);
      });
  }, [league, date, manual]);

  const pickGame = (g) => {
    setGame(g);
    if (!form.name || form.name === autoName(game)) set('name', autoName(g));
  };
  const autoName = (g) => (g ? `${g.away.abbr} @ ${g.home.abbr} Squares` : '');

  const leagueInfo = leagues.find((l) => l.id === league);
  const halves = !manual && leagueInfo?.periods && !leagueInfo.periods.includes('q1');
  useEffect(() => {
    if (halves) set('payouts', PRESETS.halfFinal.payouts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [halves]);
  const total = Object.values(form.payouts).reduce((a, b) => a + (Number(b) || 0), 0);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (!manual && !game) return setErr('Pick a game, or switch to entering teams manually.');
    if (total > 100) return setErr('Payouts add up to more than 100%.');
    setBusy(true);
    try {
      const body = {
        name: form.name || (manual ? `${form.awayName} @ ${form.homeName}` : autoName(game)),
        league,
        priceCents: Math.round(parseFloat(form.price || '0') * 100),
        maxPerPlayer: parseInt(form.maxPerPlayer || '0', 10),
        payouts: form.payouts,
        paymentInfo: form.paymentInfo,
        notes: form.notes,
        ...(manual
          ? {
              home: { name: form.homeName, abbr: form.homeAbbr || form.homeName.slice(0, 3) },
              away: { name: form.awayName, abbr: form.awayAbbr || form.awayName.slice(0, 3) },
              gameTime: form.gameTime ? new Date(form.gameTime).toISOString() : null,
            }
          : { home: game.home, away: game.away, gameTime: game.date, espnEventId: game.id }),
      };
      const r = await api('/api/admin/pools', { method: 'POST', body });
      await refresh();
      nav(`/admin/p/${r.slug}`);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <TopBar right={<button className="btn ghost sm" onClick={() => nav('/')}>Cancel</button>} />
      <form className="wrap stack" onSubmit={submit} style={{ maxWidth: 760 }}>
        <h1>New pool</h1>

        <div className="card stack">
          <div className="spread">
            <h2>1. The game</h2>
            <div className="seg">
              <button type="button" className={!manual ? 'on' : ''} disabled={!liveScores} onClick={() => setManual(false)}>Pick from schedule</button>
              <button type="button" className={manual ? 'on' : ''} onClick={() => setManual(true)}>Enter manually</button>
            </div>
          </div>
          {!manual ? (
            <>
              <div className="row">
                <div className="seg">
                  {leagues.map((l) => (
                    <button type="button" key={l.id} className={league === l.id ? 'on' : ''} onClick={() => { setLeague(l.id); setGame(null); }}>
                      {l.label}
                    </button>
                  ))}
                </div>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{ width: 'auto' }} title="Leave blank for the next 7 days" />
                {date && <button type="button" className="btn ghost sm" onClick={() => setDate('')}>Next 7 days</button>}
              </div>
              <div className="small muted">Picking a scheduled game turns on live scoring, so winners fill in automatically as each quarter or half ends.</div>
              {gamesErr && <div className="error">{gamesErr}. You can still enter the teams manually.</div>}
              {!games ? (
                <div className="muted small">Loading schedule…</div>
              ) : games.length === 0 && !gamesErr ? (
                <div className="muted small">No games found for that date.</div>
              ) : (
                <>
                {games.length > 12 && (
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teams" />
                )}
                <div className="games">
                  {games
                    .filter((g) => !q || `${g.away.name} ${g.home.name} ${g.away.abbr} ${g.home.abbr}`.toLowerCase().includes(q.toLowerCase()))
                    .map((g) => (
                    <button type="button" key={g.id} className={`game ${game?.id === g.id ? 'sel' : ''}`} onClick={() => pickGame(g)}>
                      <div>
                        <div style={{ fontWeight: 700 }}>{g.away.name} @ {g.home.name}</div>
                        <div className="small muted">{fmtTime(g.date)}{g.state !== 'pre' ? ` · ${g.detail}` : ''}</div>
                      </div>
                      <span className="pill gray">{game?.id === g.id ? 'Selected' : 'Pick'}</span>
                    </button>
                  ))}
                </div>
                </>
              )}
            </>
          ) : (
            <div className="stack">
              <div className="grid2">
                <label className="field">Away team (across the top)<input value={form.awayName} onChange={(e) => set('awayName', e.target.value)} required placeholder="Kansas City Chiefs" /></label>
                <label className="field">Away abbreviation<input value={form.awayAbbr} onChange={(e) => set('awayAbbr', e.target.value.toUpperCase())} maxLength={5} placeholder="KC" /></label>
                <label className="field">Home team (down the side)<input value={form.homeName} onChange={(e) => set('homeName', e.target.value)} required placeholder="Detroit Lions" /></label>
                <label className="field">Home abbreviation<input value={form.homeAbbr} onChange={(e) => set('homeAbbr', e.target.value.toUpperCase())} maxLength={5} placeholder="DET" /></label>
              </div>
              <label className="field">Kickoff (optional)<input type="datetime-local" value={form.gameTime} onChange={(e) => set('gameTime', e.target.value)} /></label>
              <div className="small muted">{liveScores ? "Manual pools don't have live scoring. You enter scores yourself on the Scores tab." : 'Live scoring is not set up on this server, so enter the teams here and type scores in on the Scores tab.'}</div>
            </div>
          )}
        </div>

        <div className="card stack">
          <h2>2. Pool settings</h2>
          <label className="field">Pool name<input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={80} placeholder="Super Bowl Squares at Arnold's" /></label>
          <div className="grid2">
            <label className="field">Price per square ($)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} /></label>
            <label className="field">Max squares per player (blank = no limit)<input type="number" min="0" max="100" inputMode="numeric" value={form.maxPerPlayer} onChange={(e) => set('maxPerPlayer', e.target.value)} /></label>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <div className="spread">
              <span className="small muted" style={{ fontWeight: 600 }}>Payouts (% of pot)</span>
              <span className={`small num ${total > 100 ? '' : 'muted'}`} style={total > 100 ? { color: 'var(--red)' } : undefined}>Total {total}%</span>
            </div>
            {halves && <div className="small muted">College basketball plays two halves, so it pays out at halftime and the final.</div>}
            <div className="seg" style={halves ? { display: 'none' } : undefined}>
              {Object.entries(PRESETS).map(([k, p]) => (
                <button type="button" key={k} className={JSON.stringify(p.payouts) === JSON.stringify(form.payouts) ? 'on' : ''} onClick={() => set('payouts', p.payouts)}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className="grid2 grid4" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {Object.keys(PERIOD_NAMES).filter((p) => !halves || p === 'q2' || p === 'final').map((p) => (
                <label key={p} className="field">
                  {PERIOD_NAMES[p]}
                  <input type="number" min="0" max="100" inputMode="numeric" value={form.payouts[p]} onChange={(e) => set('payouts', { ...form.payouts, [p]: Number(e.target.value) })} />
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="card stack">
          <h2>3. Info for players</h2>
          <label className="field">
            How to pay (shown after they claim)
            <textarea value={form.paymentInfo} onChange={(e) => set('paymentInfo', e.target.value)} maxLength={500} placeholder="Venmo @your-handle, or cash at the party before kickoff." />
          </label>
          <label className="field">
            Rules or notes (optional)
            <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} maxLength={1000} placeholder="Winners get paid at the end of the night." />
          </label>
          <div className="small dim">This app never handles money. Collect payments however you normally do and mark squares paid here.</div>
        </div>

        {err && <div className="error">{err}</div>}
        {bill.enabled && !user.isOwner && (
          <div className="small muted" style={{ textAlign: 'right' }}>
            {user.freeBoardsLeft > 0
              ? 'This board uses your free credit.'
              : `After you create it, activate this board for ${money(bill.priceCents)} so players can claim squares.`}
          </div>
        )}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create pool'}</button>
        </div>
      </form>
    </>
  );
}
