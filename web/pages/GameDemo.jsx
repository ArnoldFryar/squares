import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { TYPES, assignments, template, slotLabel } from '../../shared/games.js';
import { PropEntry, Slots, choice } from '../Games.jsx';
import { TopBar } from './Home.jsx';
import { Matchup } from '../components.jsx';

const sample = {
  home: { abbr: 'DET', name: 'Detroit' }, away: { abbr: 'CHI', name: 'Chicago' },
  activated: true, slug: 'sample', priceCents: 0,
};
const names = ['Jordan', 'Lee', 'Jules', 'Morgan', 'Sky', 'Quinn', 'Alex', 'Taylor', 'Sam', 'Dee', 'Blair'];
const candidates = ['J. Reed', 'A. Cole', 'M. Baker', 'C. Grant', 'D. Hart', 'S. Dale', 'R. Miles', 'T. Jones', 'P. King', 'L. Clark'];
const questions = template().slice(0, 3).map((q, idx) => ({ ...q, idx }));

function SamplePicks() {
  const [entry, setEntry] = useState(null);
  const data = { pool: { ...sample, config: {} }, summary: { questions } };
  if (!entry) return <PropEntry data={data} demoSubmit={setEntry} />;
  const correct = [1, 1, 0];
  const points = entry.picks.filter((p, i) => p === correct[i]).length;
  return <section className="card stack"><h2>{entry.name} · {points} of 3 correct</h2>
    <p>Chicago led 14–10 at halftime. Detroit won 24–17. The teams scored 41 points.</p>
    {questions.map(q => <div key={q.idx}>{q.prompt} {q.line} · {choice(q.options[correct[q.idx]], sample)} {entry.picks[q.idx] === correct[q.idx] ? '✓' : '✕'}</div>)}
    <span>Your total was {Math.abs(41 - entry.tiebreaker)} points away.</span>
  </section>;
}

function SampleDraw({ type }) {
  const [slot, setSlot] = useState(null);
  const config = { range: 5, candidates, award: 'Game MVP' };
  const list = assignments(type, config);
  const slotMap = slot == null ? null : list.map((_, i) => list[(i * 7 + 3) % 11]);
  const margin = type === 'margin';
  const pool = { ...sample, config, gameType: type, slotCount: 11, slotMap,
    drawnAt: !!slotMap, game: slotMap && { away: 14, home: 17, state: 'post', detail: 'Final' } };
  const winner = slotMap?.indexOf(margin ? 3 : candidates[3]);
  const squares = slotMap ? names.map((n, idx) => ({ name: idx === slot ? 'You' : n, idx })) : [];
  const summary = { results: slotMap ? [{ winner: { idx: winner } }] : [] };
  return <div className="card stack">
    <Matchup pool={pool} />
    {slotMap ? <div className="success">
      You drew {slotLabel(pool, slot)}. {margin ? 'Detroit won by 3.' : 'C. Grant won MVP.'} Winner · {squares[winner].name}
    </div> : <b>Tap a slot to see a sample draw and result.</b>}
    <Slots data={{ pool, summary, squares }} mine={new Set([slot])} onCell={slotMap ? null : setSlot} />
  </div>;
}

export default function GameDemo({ config }) {
  const { type } = useParams();
  const [round, setRound] = useState(0);
  if (!['margin', 'props', 'mvp'].includes(type)) return <Navigate to="/demo" replace />;
  return <>
    <TopBar right={<Link className="btn primary sm" to={config.user ? '/admin/new' : '/signup'}>Create a board</Link>} />
    <main className="wrap stack party">
      <div className="spread"><h1>{TYPES[type]} demo</h1><button className="btn sm" onClick={() => setRound(round + 1)}>Reset</button></div>
      <span className="small muted">Chicago @ Detroit · Sample game. Your changes stay on this page.</span>
      <div key={type + round}>{type === 'props' ? <SamplePicks /> : <SampleDraw type={type} />}</div>
      <Link to="/demo">Try classic squares</Link>
    </main>
  </>;
}
