import { TYPES, descriptions, prizes, template, slotCount } from '../../shared/games.js';
import { GameSetup, gameSettings, serializeSettings } from '../GameSetup.jsx';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, fmtTime, money } from '../lib.js';
import { TopBar } from './Home.jsx';
import { Spinner, shortTeamName } from '../components.jsx';
import { PERIOD_LABELS, SCORING_FORMATS, STANDARD_PAYOUTS, OVERTIME_PAYOUTS, defaultPayouts, periodsFor } from '../../shared/scoring.js';

const PRESETS = {
  standard: { label: '20/20/20/40', payouts: STANDARD_PAYOUTS },
  even: { label: 'Even 25 each', payouts: { q1: 25, q2: 25, q3: 25, final: 25 } },
  halfFinal: { label: 'Half & Final 50/50', payouts: { q1: 0, q2: 50, q3: 0, final: 50 } },
  final: { label: 'Final only', payouts: { q1: 0, q2: 0, q3: 0, final: 100 } },
};
const TZ = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York';
  } catch {
    return 'America/New_York';
  }
})();
const localDay = (d) => new Date(d).toLocaleDateString('en-CA');
const todayStr = () => localDay(Date.now());
const tomorrowStr = () => localDay(Date.now() + 86400000);
function dayLabel(iso) {
  const d = localDay(iso);
  if (d === todayStr()) return 'Today';
  if (d === tomorrowStr()) return 'Tomorrow';
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
}
const SHORT = { ncaaf: 'College FB', ncaab: 'College BB' };
const narrow = () => typeof window !== 'undefined' && window.innerWidth < 520;
const timeLabel = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function GameCard({ g, selected, onPick }) {
  const live = g.state === 'in';
  return (
    <button type="button" className={`gcard ${selected ? 'sel' : ''}`} onClick={() => onPick(g)} aria-pressed={selected}>
      <div className="gtime">
        {live ? (
          <>
            <span className="pill red" style={{ padding: '2px 8px' }}><span className="dot-live" />Live</span>
            {g.detail && <span className="tiny muted">{g.detail}</span>}
          </>
        ) : (
          <span className="num">{timeLabel(g.date)}</span>
        )}
      </div>
      <div className="gteams">
        {[g.away, g.home].map((t, i) => (
          <div key={i} className="tline">
            <span className="tdot" style={{ background: t.color || (i ? '#1d4ed8' : '#b91c1c') }} />
            <span className="tabbr">{t.abbr}</span>
            <span className="tname" title={t.name}>
              <span className="full-name">{t.name}</span>
              {shortTeamName(t.name) !== t.name && <span className="short-name">{shortTeamName(t.name)}</span>}
            </span>
            {i === 1 && <span className="tiny dim thome">home</span>}
          </div>
        ))}
      </div>
      <div className={`gcheck ${selected ? 'on' : ''}`}>{selected ? '✓' : ''}</div>
    </button>
  );
}

export default function NewPool(props) {
  const [params] = useSearchParams();
  const slug = params.get('party') || params.get('rematch');
  return slug ? <RematchForm party={params.has('party')} key={slug} slug={slug} {...props} /> : <PoolForm {...props} />;
}

function RematchForm({ slug, ...props }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    api(`/api/admin/pools/${encodeURIComponent(slug)}`)
      .then(({ pool, summary }) => { if (current) setSource({ ...pool, questions: summary.questions }); })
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

function PoolForm({ config, refresh, source, party }) {
  const [type, setType] = useState(party ? (source.gameType === 'squares' ? 'margin' : 'squares') : source?.gameType || 'squares');
  const [settings, setSettings] = useState(() => gameSettings(type, source));
  const isSheet = type === 'props';
  const special = !!prizes[type];
  const capacity = slotCount({ game_type: type, config: serializeSettings(type, settings) });
  const unit = isSheet ? 'entry' : type === 'squares' ? 'square' : 'slot';
  function choose(next) {
    if (next === type) return;
    setType(next);
    set('maxPerPlayer', source?.gameType === next && source.maxPerPlayer ? String(source.maxPerPlayer) : '');
    setSettings(gameSettings(next, source));
    set('payouts', prizes[next] || defaultPayouts(league, scoringFormat));
    if (next === 'props' && ['nba', 'ncaab'].includes(league) && source?.gameType !== 'props') {
      setSettings({ questions: template(10, true) });
    }
    if (form.name === autoName(game)) set('name', '');
    setErr('');
  }
  const { leagues, liveScores, billing: bill = {}, user } = config;
  const nav = useNavigate();
  const [league, setLeague] = useState(source?.league || 'nfl');
  const [games, setGames] = useState(null);
  const [gamesErr, setGamesErr] = useState('');
  const [manual, setManual] = useState(party || !liveScores);
  const [game, setGame] = useState(null);
  const [dayMode, setDayMode] = useState('upcoming');
  const [pickDate, setPickDate] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [scoringFormat, setScoringFormat] = useState(source?.scoringFormat || 'standard');
  const [form, setForm] = useState({
    name: '',
    price: source ? String(source.priceCents / 100) : '10',
    maxPerPlayer: source?.maxPerPlayer ? String(source.maxPerPlayer) : '',
    payouts: (!party && source?.payouts) || prizes[type] || defaultPayouts(source?.league, scoringFormat),
    paymentInfo: source?.paymentInfo || '',
    notes: source?.notes || '',
    autoDraw: source ? !!source.autoDraw : true,
    homeName: '', homeAbbr: '', awayName: '', awayAbbr: '', gameTime: '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  // College basketball has too many games for a week view, so it starts on Today.
  const busyLeague = league === 'ncaab';
  const mode = busyLeague && dayMode === 'upcoming' ? 'today' : dayMode;
  const day = mode === 'today' ? todayStr() : mode === 'tomorrow' ? tomorrowStr() : mode === 'pick' ? pickDate : '';

  useEffect(() => {
    if (manual) return undefined;
    if (mode === 'pick' && !pickDate) {
      setGames([]);
      return undefined;
    }
    let stale = false;
    setGames(null);
    setGamesErr('');
    const qs = new URLSearchParams({ league, tz: TZ });
    if (day) qs.set('day', day);
    api(`/api/admin/games?${qs}`)
      .then((d) => !stale && setGames(d.games))
      .catch((e) => {
        if (stale) return;
        setGames([]);
        setGamesErr(e.message);
      });
    return () => {
      stale = true;
    };
  }, [league, day, mode, pickDate, manual]);

  const pickGame = (g) => {
    setGame(g);
    if (!form.name || form.name === autoName(game)) set('name', autoName(g));
  };
  const autoName = (g) => (g ? `${g.away.abbr} @ ${g.home.abbr} ${TYPES[type]}` : '');

  const halves = league === 'ncaab';
  const periods = special ? Object.keys(prizes[type]) : periodsFor(league, scoringFormat);
  const total = periods.reduce((sum, p) => sum + (Number(form.payouts[p]) || 0), 0);
  const changeFormat = (format) => {
    if (format === scoringFormat) return;
    setScoringFormat(format);
    set('payouts', defaultPayouts(league, format));
  };
  const changeLeague = (nextLeague) => {
    if (nextLeague === league) return;
    setLeague(nextLeague);
    if (isSheet && settings.questions.length === 10 && JSON.stringify(settings.questions) === JSON.stringify(template(10, ['nba', 'ncaab'].includes(league)))) {
      setSettings({ questions: template(10, ['nba', 'ncaab'].includes(nextLeague)) });
    }
    if (form.name === autoName(game)) set('name', '');
    setGame(null);
    setTeamSearch('');
    if (nextLeague === 'ncaab' || halves) {
      setScoringFormat('standard');
      set('payouts', prizes[type] || defaultPayouts(nextLeague, 'standard'));
    }
  };
  const presets = halves
    ? { halfFinal: { label: 'Half & Final 50/50', payouts: defaultPayouts(league, 'standard') } }
    : scoringFormat === 'overtime' ? { overtime: { label: 'Even 20 each', payouts: OVERTIME_PAYOUTS } } : PRESETS;
  const visibleGames = games?.filter((g) => `${g.away.name} ${g.home.name} ${g.away.abbr} ${g.home.abbr}`.toLowerCase().includes(teamSearch.trim().toLowerCase()));

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const start = party ? source.gameTime : manual ? form.gameTime : game?.date;
    if (isSheet && (game?.state === 'in' && !manual || (start && new Date(start) <= new Date()))) {
      return setErr('This game has started. Choose a future kickoff for the prop sheet.');
    }
    if (!manual && !game) return setErr('Pick a game, or switch to entering teams manually.');
    if (total > 100) return setErr('Payouts add up to more than 100%.');
    setBusy(true);
    try {
      const body = {
        gameType: type,
        config: serializeSettings(type, settings),
        name: form.name || (party ? autoName(source) : manual ? `${form.awayName} @ ${form.homeName}${type === 'squares' ? '' : ' ' + TYPES[type]}` : autoName(game)),
        league,
        priceCents: Math.round(parseFloat(form.price || '0') * 100),
        maxPerPlayer: parseInt(form.maxPerPlayer || '0', 10),
        scoringFormat: special ? 'standard' : scoringFormat,
        payouts: form.payouts,
        paymentInfo: form.paymentInfo,
        notes: form.notes,
        autoDraw: form.autoDraw,
        ...(party ? {
          partyFrom: source.slug, espnEventId: source.espnEventId,
          home: source.home, away: source.away, gameTime: source.gameTime,
        } : manual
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
        <h1>{party ? 'Add a game to this party' : source ? 'Rematch' : 'New pool'}</h1>
        <div className="game-picker">
          {Object.entries(TYPES).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={id === type} onClick={() => choose(id)}>
              <b>{label}</b><span className="small">{descriptions[id]}</span>
            </button>
          ))}
        </div>
        {source && !party && (
          <p className="muted" style={{ margin: 0 }}>
            Settings copied from {source.name}. Pick the next game to start a fresh board.
          </p>
        )}

        {party ? <div className="card stack">
          <h2>{source.away.name} @ {source.home.name}</h2>
          <div className="small muted">Everyone with a party link can see all active boards in this party, including {source.name}.</div>
        </div> : <div className="card stack">
          <div className="spread">
            <h2>The game</h2>
            <div className="seg">
              <button type="button" className={!manual ? 'on' : ''} disabled={!liveScores} onClick={() => setManual(false)}>Pick from schedule</button>
              <button type="button" className={manual ? 'on' : ''} onClick={() => setManual(true)}>Enter manually</button>
            </div>
          </div>
          <div className="chips" role="tablist" aria-label="League">
            {leagues.map((l) => (
              <button
                type="button"
                key={l.id}
                role="tab"
                aria-selected={league === l.id}
                className={`chip ${league === l.id ? 'on' : ''}`}
                onClick={() => changeLeague(l.id)}
              >
                {narrow() && SHORT[l.id] ? SHORT[l.id] : l.label}
              </button>
            ))}
          </div>
          {!manual ? (
            <>
              <div className="chips" aria-label="When">
                {!busyLeague && (
                  <button type="button" className={`chip sm ${mode === 'upcoming' ? 'on' : ''}`} onClick={() => setDayMode('upcoming')}>{narrow() ? '7 days' : 'Next 7 days'}</button>
                )}
                <button type="button" className={`chip sm ${mode === 'today' ? 'on' : ''}`} onClick={() => setDayMode('today')}>Today</button>
                <button type="button" className={`chip sm ${mode === 'tomorrow' ? 'on' : ''}`} onClick={() => setDayMode('tomorrow')}>Tomorrow</button>
                <button type="button" className={`chip sm ${mode === 'pick' ? 'on' : ''}`} onClick={() => setDayMode('pick')}>{narrow() ? 'Date…' : 'Pick a date'}</button>
              </div>
              {mode === 'pick' && (
                <label className="field">
                  Game date
                  <input type="date" value={pickDate} min={todayStr()} onChange={(e) => setPickDate(e.target.value)} />
                </label>
              )}
              {gamesErr && <div className="error">{gamesErr}. You can still enter the teams manually.</div>}
              {!games ? (
                <div className="muted small">Loading games…</div>
              ) : mode === 'pick' && !pickDate ? (
                <div className="muted small">Choose a date to see games.</div>
              ) : games.length === 0 && !gamesErr ? (
                <div className="empty-games small muted">
                  No upcoming games {mode === 'upcoming' ? 'in the next 7 days' : mode === 'pick' ? 'on that date' : mode}.{' '}
                  {mode !== 'pick' && <button type="button" className="linkish" onClick={() => setDayMode('pick')}>Pick a date</button>}
                </div>
              ) : (
                <>
                  {games.length > 10 && <input value={teamSearch} onChange={(e) => setTeamSearch(e.target.value)} placeholder="Search teams" aria-label="Search teams" />}
                  {teamSearch && !visibleGames.length && <div className="small muted">No games match that team.</div>}
                  <div className="glist">
                    {(() => {
                      const out = [];
                      let last = '';
                      for (const g of visibleGames) {
                        const label = dayLabel(g.date);
                        if (label !== last) {
                          out.push(<div key={`h-${label}`} className="gday">{label}</div>);
                          last = label;
                        }
                        out.push(<GameCard key={g.id} g={g} selected={game?.id === g.id} onPick={pickGame} />);
                      }
                      return out;
                    })()}
                  </div>
                </>
              )}
              <div className="tiny dim">Scheduled games include live scores. The home team is listed second.</div>
            </>
          ) : (
            <div className="stack">
              <div className="grid2">
                <label className="field">Away team<input value={form.awayName} onChange={(e) => set('awayName', e.target.value)} required placeholder="Kansas City Chiefs" /></label>
                <label className="field">Away abbreviation<input value={form.awayAbbr} onChange={(e) => set('awayAbbr', e.target.value.toUpperCase())} maxLength={5} placeholder="KC" /></label>
                <label className="field">Home team<input value={form.homeName} onChange={(e) => set('homeName', e.target.value)} required placeholder="Detroit Lions" /></label>
                <label className="field">Home abbreviation<input value={form.homeAbbr} onChange={(e) => set('homeAbbr', e.target.value.toUpperCase())} maxLength={5} placeholder="DET" /></label>
              </div>
              <label className="field">Kickoff {isSheet ? '(leave blank to lock manually)' : '(optional)'}<input type="datetime-local" value={form.gameTime} onChange={(e) => set('gameTime', e.target.value)} /></label>
              <div className="small muted">{liveScores ? "Manual pools don't have live scoring. You enter scores yourself on the Scores tab." : 'Live scoring is not set up on this server, so enter the teams here and type scores in on the Scores tab.'}</div>
            </div>
          )}
        </div>}

        {type !== 'squares' && <div className="card stack">
          <h2>{TYPES[type]}</h2>
          <GameSetup type={type} game={party ? source : manual ? null : game} league={league} value={settings} change={setSettings} />
        </div>}
        <div className="card stack">
          <h2>Pool settings</h2>
          <label className="field">Pool name<input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={80} placeholder="For example: Office Super Bowl Squares" /></label>
          <div className="grid2">
            <label className="field">Price per {unit} ($)<input type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value)} /></label>
            {!isSheet && <label className="field">Max {unit}s per player (blank = no limit)<input type="number" min="0" max={capacity || 31} inputMode="numeric" value={form.maxPerPlayer} onChange={(e) => set('maxPerPlayer', e.target.value)} /></label>}
          </div>
          {!isSheet && <label className="check">
            <input type="checkbox" checked={form.autoDraw} onChange={(e) => set('autoDraw', e.target.checked)} />
            Draw automatically when all {unit}s are claimed or at kickoff
          </label>}
          {special ? null : halves ? (
            <div className="small muted">College basketball plays two halves, so it pays out at halftime and the final.</div>
          ) : (
            <label className="field">
              Scoring format
              <select value={scoringFormat} onChange={(e) => changeFormat(e.target.value)}>
                {Object.entries(SCORING_FORMATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          )}
          {!special && scoringFormat === 'overtime' && (
            <div className="small muted">Score regulation and the final separately when the game goes to overtime. In regulation games, the regulation share goes to the final winner.</div>
          )}
          <div className="stack" style={{ gap: 8 }}>
            <div className="spread">
              <span className="small muted" style={{ fontWeight: 600 }}>Payout split (% of pot)</span>
              <span className={`small num ${total > 100 ? '' : 'muted'}`} style={total > 100 ? { color: 'var(--red)' } : undefined}>Total {total}%</span>
            </div>
            {!special && <div className="seg">
              {Object.entries(presets).map(([k, p]) => (
                <button type="button" key={k} className={JSON.stringify(p.payouts) === JSON.stringify(form.payouts) ? 'on' : ''} onClick={() => set('payouts', p.payouts)}>
                  {p.label}
                </button>
              ))}
            </div>}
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
          <h2>Info for players</h2>
          <label className="field">
            How to pay
            <textarea value={form.paymentInfo} onChange={(e) => set('paymentInfo', e.target.value)} maxLength={500} placeholder="Venmo @your-handle, or cash at the party before kickoff." />
          </label>
          <label className="field">
            Rules or notes (optional)
            <textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} maxLength={1000} placeholder="Winners get paid at the end of the night." />
          </label>
          <div className="small dim">This app never handles money. Collect payments however you normally do and record payments here.</div>
        </div>

        {err && <div className="error">{err}</div>}
        <div className="create-bar">
          <div className="create-bar-info">
            <div className="small" style={{ fontWeight: 700 }}>{form.name || autoName(game) || 'New pool'}</div>
            {bill.enabled && !user.isOwner && (
              <div className="tiny muted">
                {user.freeBoardsLeft > 0
                  ? 'Uses your free board'
                  : `Activate for ${money(bill.priceCents)} after you create it`}
              </div>
            )}
          </div>
          <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Create pool'}</button>
        </div>
      </form>
    </>
  );
}
