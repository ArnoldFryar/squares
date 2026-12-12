import { useState } from 'react';
import { api, fmtTime } from './lib.js';
import { kinds, template, optionsFor, hasLine } from '../shared/games.js';

export function gameSettings(type, source) {
  if (source?.gameType === type) {
    if (type === 'props') return { questions: source.questions };
    if (type === 'mvp') return { award: source.config.award, names: source.config.candidates.join('\n') };
    return source.config;
  }
  if (type === 'margin') return { range: 10 };
  if (type === 'mvp') return { award: 'Super Bowl MVP', names: '' };
  if (type === 'props') return { questions: template() };
  return {};
}

export function serializeSettings(type, config) {
  return type === 'mvp' ? { award: config.award, candidates: config.names.split('\n').map(s => s.trim()).filter(Boolean) } : config;
}

function PlayerList({ value, change, game }) {
  const [players, setPlayers] = useState([]);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const names = serializeSettings('mvp', value).candidates;
  async function load() {
    setMessage('Loading player list…');
    try {
      const result = await api('/api/admin/roster?home=' + game.home.id + '&away=' + game.away.id);
      setPlayers(result.players);
      if (!names.length) {
        const suggestions = [];
        for (const team of [game.away, game.home]) {
          for (const [pos, count] of Object.entries({ QB: 1, RB: 2, WR: 3, TE: 1 })) {
            const matches = result.players.filter(p => p.team === team.abbr && p.position === pos);
            suggestions.push(...matches.slice(0, count).map(p => p.name));
          }
        }
        change({ ...value, names: [...new Set(suggestions)].join('\n') });
      }
      setMessage('Review the suggestions. Team lists can include former players.');
    } catch (err) { setMessage(err.message); }
  }
  return <>
    <label className="field">Award name<input maxLength={70} value={value.award} onChange={e => change({ ...value, award: e.target.value })} /></label>
    {game?.home.id && game?.away.id && <button className="btn" type="button" onClick={load}>Suggest NFL players</button>}
    {message && <span className="small muted">{message}</span>}
    {!!players.length && <>
      <input type="search" aria-label="Search roster" placeholder="Search roster" value={search} onChange={e => setSearch(e.target.value)} />
      <div className="row">
        {players.filter(p => !names.includes(p.name) && p.name.toLowerCase().includes(search.toLowerCase())).slice(0, 8).map((p, i) =>
          <button key={i} type="button" className="btn sm" onClick={() => change({ ...value, names: [...names, p.name].join('\n') })}>+ {p.name} · {p.team}</button>)}
      </div>
    </>}
    <label className="field">Candidates ({names.length} of 30)
      <textarea rows={6} placeholder="One player per line" value={value.names} onChange={e => change({ ...value, names: e.target.value })} />
    </label>
    <span className="small muted">Enter 10 to 30 names, or leave this blank and finish in Settings before accepting claims. The field covers anyone else. The first claim locks the list.</span>
  </>;
}

function Questions({ questions, set, basketball }) {
  function update(i, patch) {
    set(questions.map((q, idx) => i === idx ? { ...q, ...patch } : q));
  }
  return <>
    <div className="row">
      <button type="button" className="btn sm" onClick={() => set(template(10, basketball))}>Load short sheet · 10</button>
      <button type="button" className="btn sm" onClick={() => set(template(20))}>Load Super Bowl · 20</button>
    </div>
    <span className="small muted">Tap a question to edit. Questions lock with the first entry. Grade custom questions in Scores.</span>
    {questions.map((q, i) => <details key={i} className="question">
      <summary>{i + 1}. {q.prompt} {q.line ?? ''} <small>{q.points} pt · {q.kind === 'manual' ? 'Manual' : 'Auto'}</small></summary>
      <div className="stack">
        <label className="field">Question<input maxLength={180} value={q.prompt} onChange={e => update(i, { prompt: e.target.value })} /></label>
        <label className="field">Grade by<select value={q.kind} onChange={e => {
          const kind = e.target.value;
          update(i, { kind, options: optionsFor(kind), line: hasLine(kind) ? 6.5 : null });
        }}>{Object.entries(kinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        {q.kind === 'manual' && <label className="field">Choices, one per line<textarea value={q.options.join('\n')} onChange={e => update(i, { options: e.target.value.split('\n') })} /></label>}
        {hasLine(q.kind) && <label className="field">Line<input type="number" step="1" min="0.5" value={q.line} onChange={e => update(i, { line: Number(e.target.value) })} /></label>}
        <label className="field">Points<input type="number" min="1" max="100" value={q.points} onChange={e => update(i, { points: Number(e.target.value) })} /></label>
        <button type="button" className="btn danger sm" disabled={questions.length === 1} onClick={() => set(questions.filter((_, idx) => idx !== i))}>Remove question</button>
      </div>
    </details>)}
    <button className="btn" type="button" disabled={questions.length >= 40} onClick={() => set([...questions, { prompt: '', kind: 'manual', options: ['Yes', 'No'], points: 1 }])}>+ Add question</button>
  </>;
}

export function GameSetup({ type, value, change, game, league }) {
  if (type === 'margin') return <label className="field">Margin range
    <select value={value.range} onChange={e => change({ range: Number(e.target.value) })}>
      {[5, 10, 15].map(n => <option key={n} value={n}>{2 * n + 1} slots · Away {n}+ to Home {n}+</option>)}
    </select>
    Draws include a tie. Larger margins go to the end slots.
  </label>;
  if (type === 'mvp') return <PlayerList value={value} change={change} game={league === 'nfl' ? game : null} />;
  if (type === 'props') return <Questions questions={value.questions} set={questions => change({ questions })} basketball={['nba', 'ncaab'].includes(league)} />;
  return null;
}

export function EditGame({ data, base, run, config }) {
  const { pool, summary } = data;
  const [settings, setSettings] = useState(() => gameSettings(pool.gameType, { ...pool, questions: summary.questions }));
  const [games, setGames] = useState([]);
  const [day, setDay] = useState('');
  if (pool.configLocked || pool.drawnAt || pool.status !== 'open' || summary.claimed) return null;
  const attach = () => run(async () => {
    const result = await api('/api/admin/games?league=' + pool.league + '&day=' + day);
    setGames(result.games);
    if (!result.games.length) throw new Error('No upcoming games on that date.');
  });
  return <>
    {config.liveScores && !pool.espnEventId && !pool.partySlug && <div className="card stack">
      <h2>Attach a scheduled game</h2>
      <input type="date" aria-label="Game date" value={day} onChange={e => setDay(e.target.value)} />
      <button className="btn" onClick={attach}>Find games</button>
      {games.map(g => <button className="btn" key={g.id} onClick={async () => {
        await run(() => api(base + '/game', { method: 'PUT', body: { id: g.id } }), 'Game linked');
      }}>{g.away.abbr} @ {g.home.abbr} · {fmtTime(g.date)}</button>)}
    </div>}
    {pool.gameType !== 'squares' && <div className="card stack">
      <h2>Game settings</h2>
      <GameSetup type={pool.gameType} value={settings} change={setSettings} league={pool.league} game={pool} />
      <button className="btn primary" onClick={() => run(() => api(base + '/config', {
        method: 'PUT', body: serializeSettings(pool.gameType, settings),
      }), 'Game settings saved')}>Save game settings</button>
    </div>}
  </>;
}
