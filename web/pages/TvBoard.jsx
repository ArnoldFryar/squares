import { Leaderboard, unit } from '../Games.jsx';
import { useParams } from 'react-router-dom';
import { usePool, money, shareUrl } from '../lib.js';
import { Board, DrawTimestamp, StatusPill, Spinner, teamColor } from '../components.jsx';
import { AnnouncementCard } from '../announcements.jsx';

export default function TvBoard() {
  const { slug } = useParams();
  const { data } = usePool(`/api/pools/${slug}`, slug);
  if (!data) return <Spinner />;
  return <TvBoardView data={data} qrSrc={`/api/pools/${slug}/qr.svg`} boardUrl={shareUrl(slug)} />;
}

export function TvBoardView({ data, qrSrc, boardUrl, demo = false }) {
  const { pool, summary } = data;
  const g = pool.game;
  return (
    <div className={`tv${demo ? ' demo-tv' : ''}`}>
      {pool.gameType === 'props' ? <Leaderboard data={data} tv /> : <Board data={data} mode="view" />}
      <div className="tv-side">
        <div className="row"><StatusPill status={pool.status} /><span className="muted">{g?.detail}</span></div>
        <h1 style={{ fontSize: 'clamp(22px, 2.2vw, 34px)' }}>{pool.name}</h1>
        <DrawTimestamp drawnAt={pool.drawnAt} />
        {pool.announcement && <AnnouncementCard announcement={pool.announcement} tv />}
        <div className="card">
          {[pool.away, pool.home].map((t, i) => (
            <div key={i} className="spread" style={{ padding: '6px 0' }}>
              <div className="row">
                <div className="team-badge" style={{ background: teamColor(t, i ? '#1d4ed8' : '#b91c1c') }}>{t.abbr}</div>
                <b style={{ fontSize: 18 }}>{t.name}</b>
              </div>
              <div className="tv-score num">{g && g.state !== 'pre' ? ((i ? g.home : g.away) ?? '…') : <span className="dim">0</span>}</div>
            </div>
          ))}
        </div>
        <div className="card stack" style={{ gap: 10 }}>
          <div className="spread"><b>{pool.priceCents ? 'Payouts' : 'Winners'}</b>{pool.priceCents ? <span className="muted num money">Pot {money(summary.pot)}</span> : <span className="muted">🏆 Bragging rights</span>}</div>
          {summary.results.filter((r) => !r.merged).map((r) => (
            <div key={r.period + (r.winner?.idx ?? "")} className="spread" style={{ fontSize: 18 }}>
              <span className="muted">{r.label}</span>
              <span>
                {r.pending ? 'Confirming score…' : r.winner ? <b style={{ color: 'var(--gold)' }}>{r.winner.name || 'Unclaimed'}</b> : <span className="num money">{r.pct ? (pool.priceCents ? money(r.amount) : '🏆') : '—'}</span>}
              </span>
            </div>
          ))}
        </div>
        {(pool.status === 'open' || demo) && (
          <div className="card" style={{ display: 'grid', justifyItems: 'center', gap: 8 }}>
            <b>{demo ? 'Scan to try the demo' : 'Scan to join'}</b>
            <div className="qr" style={{ maxWidth: 200 }}><img src={qrSrc} alt="QR code for the board" /></div>
            <div className="small muted mono">{boardUrl.replace(/^https?:\/\//, '')}</div>
            <div className="muted num">{pool.gameType === 'props' ? summary.claimed + ' entries' : (pool.slotCount ?? 100) - summary.claimed + ' ' + (pool.gameType ? unit(pool) : 'square') + 's left'}<span className="money"> · {pool.priceCents ? money(pool.priceCents) : 'free'} each</span></div>
          </div>
        )}
        {!demo && <div className="tiny dim tv-credit">Run your own board at gotsquares.com</div>}
      </div>
    </div>
  );
}
