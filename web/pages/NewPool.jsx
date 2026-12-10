import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, fmtTime, money } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Spinner } from '../components.jsx';
import { PERIOD_LABELS, SCORING_FORMATS, STANDARD_PAYOUTS, OVERTIME_PAYOUTS, defaultPayouts, periodsFor } from '../../shared/scoring.js';

const PRESETS = {
  standard: { label: 'Standard 20/20/20/40', payouts: STANDARD_PAYOUTS },
  even: { label: 'Even 25 each', payouts: { q1: 25, q2: 25, q3: 25, final: 25 } },
  halfFinal: { label: 'Half & Final 50/50', payouts: { q1: 0, q2: 50, q3: 0, final: 50 } },
  final: { label: 'Final only', payouts: { q1: 0, q2: 0, q3: 0, final: 100 } },
};
export default function NewPool(props) {
  const [params] = useSearchParams();
  const slug = params.get('rematch');
  return slug ? <RematchForm key={slug} slug={slug} {...props} /> : <PoolForm {...props} />;
}

function RematchForm({ slug, ...props }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    api(`/api/admin/pools/${encodeURIComponent(slug)}`)
      .then(({ pool }) => { if (current) setSource(pool); })
      .catch((err) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [slug]);
  if (error) {
    return (
      <div className="wrap stack">
        <div className="error">Could not copy board settings. {error}</div>
        <div className="row"><Link className="btn" to="/admin/new">Create a new pool</Link></div>
      </div>
    );
  }
  return source ? <PoolForm {...props} source={source} /> : <Spinner />;
}

function PoolForm({ config, refresh, source }) {
  const { leagues, liveScores, billing: bill = {}, user } = config;
  const nav = useNavigate();
  const [league, setLeague] = useState(source?.league || 'nfl');
  const [games, setGames] = useState(null);
  const [gamesErr, setGamesErr] = useState('');
  const [manual, setManual] = useState(!liveScores);
  const [game, setGame] = useState(null);
  const [date, setDate] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [scoringFormat, setScoringFormat] = useState(source?.scoringFormat || 'standard');
  const [form, setForm] = useState({
    name: '',
    price: source ? String(source.priceCents / 100) : '10',
    maxPerPlayer: source?.maxPerPlayer ? String(source.maxPerPlayer) : '',
    payouts: source?.payouts || defaultPayouts(source?.league, scoringFormat),
    paymentInfo: source?.paymentInfo || '',
    notes: source?.notes || '',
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

  const halves = league === 'ncaab';
  const periods = periodsFor(league, scoringFormat);
  const total = periods.reduce((sum, p) => sum + (Number(form.payouts[p]) || 0), 0);
  const changeFormat = (format) => {
    if (format === scoringFormat) return;
    setScoringFormat(format);
    set('payouts', defaultPayouts(league, format));
  };
  const changeLeague = (nextLeague) => {
    if (nextLeague === league) return;
    setLeague(nextLeague);
    if (form.name === autoName(game)) set('name', '');
    setGame(null);
    setTeamSearch('');
    if (nextLeague === 'ncaab' || halves) {
      setScoringFormat('standard');
      set('payouts', defaultPayouts(nextLeague, 'standard'));
    }
  };
  const presets = halves
    ? { halfFinal: { label: 'Half & Final 50/50', payouts: defaultPayouts(league, 'standard') } }
    : scoringFormat === 'overtime' ? { overtime: { label: 'Even 20 each', payouts: OVERTIME_PAYOUTS } } : PRESETS;
  const visibleGames = games?.filter((g) => `${g.away.name} ${g.home.name} ${g.away.abbr} ${g.home.abbr}`.toLowerCase().includes(teamSearch.trim().toLowerCase()));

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
        scoringFormat,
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
      <TopBar right={<button className="btn ghost sm" onClick={() => nav(source ? `/admin/p/${source.slug}` : '/')}>Cancel</button>} />
      <form className="wrap stack" onSubmit={submit} style={{ maxWidth: 760 }}>
        <h1>{source ? 'Rematch' : 'New pool'}</h1>
        {source && (
          <p className="muted" style={{ margin: 0 }}>
            Settings copied from {source.name}. Pick the next game to start a fresh board with open squares.
          </p>
        )}

        <div className="card stack">
          <div className="spread">
            <h2>1. The game</h2>
            <div className="seg">
              <button type="button" className={!manual ? 'on' : ''} disabled={!liveScores} onClick={() => setManual(false)}>Pick from schedule</button>
              <button type="button" className={manual ? 'on' : ''} onClick={() => setManual(true)}>Enter manually</button>
            </div>
          </div>
          <div className="seg" aria-label="League">
            {leagues.map((l) => (
              <button type="button" key={l.id} className={league === l.id ? 'on' : ''} aria-pressed={league === l.id} onClick={() => changeLeague(l.id)}>
                {l.label}
              </button>
            ))}
          </div>
          {!manual ? (
            <>
              <div className="row">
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
                  {games.length > 12 && <input value={teamSearch} onChange={(e) => setTeamSearch(e.target.value)} placeholder="Search teams" aria-label="Search teams" />}
                  {teamSearch && !visibleGames.length && <div className="small muted">No games match that team.</div>}
                  <div className="games">
                    {visibleGames.map((g) => (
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
            {halves ? (
              <div className="small muted">College basketball plays two halves, so it pays out at halftime and the final.</div>
            ) : (
              <label className="field">
                Scoring format
                <select value={scoringFormat} onChange={(e) => changeFormat(e.target.value)}>
                  {Object.entries(SCORING_FORMATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            )}
            {scoringFormat === 'overtime' && (
              <div className="small muted">Score regulation and the final separately when the game goes to overtime. In regulation games, the regulation share goes to the final winner.</div>
            )}
            <div className="seg">
              {Object.entries(presets).map(([k, p]) => (
                <button type="button" key={k} className={JSON.stringify(p.payouts) === JSON.stringify(form.payouts) ? 'on' : ''} onClick={() => set('payouts', p.payouts)}>
                  {p.label}
                </button>
              ))}
            </div>
            <div className={`grid2 grid4 payout-fields${halves ? ' halves' : scoringFormat === 'overtime' ? ' overtime' : ''}`}>
              {periods.map((p) => (
                <label key={p} className="field">
                  {PERIOD_LABELS[p]}
                  <input type="number" min="0" max="100" inputMode="numeric" value={form.payouts[p] ?? 0} onChange={(e) => set('payouts', { ...form.payouts, [p]: Number(e.target.value) })} />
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
