import { slotLabel } from '../shared/games.js';
// "Share my win": draws a 1080x1350 image of a winning square in the browser and hands it to the
// phone's share sheet (or downloads it where sharing files isn't supported). No server work.
import { shareUrl } from './lib.js';

const W = 1080;
const H = 1350;
const FONT = getComputedStyle(document.documentElement).getPropertyValue('--font') || 'sans-serif';
const C = { bg: '#0b1328', panel: '#131f3a', line: '#22335a', text: '#f8fafc', muted: '#94a3b8', green: '#4ade80', gold: '#f5b301', goldInk: '#3d2a00', slate: '#3e4e70' };

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx, text, maxWidth, size, weight = 800) {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}`;
  while (s > 40 && ctx.measureText(text).width > maxWidth) {
    s -= 4;
    ctx.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

const loadImage = (src) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => resolve(null);
  img.src = src;
});

export async function drawWinCard(pool, result) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const squarey = await loadImage('/squarey.png');

  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#16254a');
  g.addColorStop(0.55, '#0f1a33');
  g.addColorStop(1, '#0b1328');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // brand
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      ctx.fillStyle = i === 1 && j === 1 ? C.green : C.slate;
      rrect(ctx, 72 + j * 22, 76 + i * 22, 18, 18, 4);
      ctx.fill();
    }
  }
  ctx.fillStyle = C.text;
  ctx.font = `800 46px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('GotSquares', 158, 110);
  if (squarey) {
    const h = 230;
    const w = (squarey.width / squarey.height) * h;
    ctx.save();
    ctx.translate(W - 80 - w / 2, 175);
    ctx.rotate(0.12);
    ctx.drawImage(squarey, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  // headline
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.gold;
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(`🏆 ${result.label.toUpperCase()} WINNER`, 72, 330, W - 144);
  const name = result.winner.name;
  const size = fitText(ctx, name, W - 144, 150);
  ctx.fillStyle = C.text;
  ctx.fillText(name, 72, 330 + 30 + size);
  const sY = 330 + 30 + size + 70;
  ctx.fillStyle = C.muted;
  ctx.font = `700 42px ${FONT}`;
  ctx.fillText(result.detail || `${pool.away.abbr} ${result.score.away}  ·  ${pool.home.abbr} ${result.score.home}`, 72, sY, W - 144);

  if (pool.slotMap || pool.gameType === 'props') {
    const label = pool.slotMap ? slotLabel(pool, result.winner.idx) : result.label;
    ctx.fillStyle = C.gold;
    ctx.textAlign = 'center';
    fitText(ctx, label, W - 144, 108);
    ctx.fillText(label, W / 2, sY + 285, W - 144);
  } else {
    // mini board with the winning square
    const P = 50;
    const CS = 43;
    const bx = (W - (P * 11 - (P - CS))) / 2 + P;
    const by = sY + 76;
    const row = Math.floor(result.winner.idx / 10);
    const col = result.winner.idx % 10;
    ctx.font = `800 24px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i === col ? C.gold : C.muted;
      ctx.fillText(String(pool.colDigits?.[i] ?? ''), bx + i * P + CS / 2, by - 26);
      ctx.fillStyle = i === row ? C.gold : C.muted;
      ctx.fillText(String(pool.rowDigits?.[i] ?? ''), bx - 34, by + i * P + CS / 2);
    }
    for (let r = 0; r < 10; r++) {
      for (let c = 0; c < 10; c++) {
        const win = r === row && c === col;
        rrect(ctx, bx + c * P, by + r * P, CS, CS, 10);
        ctx.fillStyle = win ? C.gold : r === row || c === col ? '#1c2b4d' : C.panel;
        ctx.fill();
        if (win) {
          ctx.fillStyle = C.goldInk;
          ctx.font = `800 17px ${FONT}`;
          ctx.fillText('WIN', bx + c * P + CS / 2, by + r * P + CS / 2 + 1);
        }
      }
    }

  }
  // footer
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.muted;
  ctx.font = `600 34px ${FONT}`;
  const poolName = pool.name.length > 40 ? `${pool.name.slice(0, 39)}…` : pool.name;
  ctx.fillText(poolName, 72, H - 120);
  ctx.fillStyle = C.green;
  ctx.font = `800 38px ${FONT}`;
  ctx.fillText('Run your own board free at gotsquares.com', 72, H - 66);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export async function shareWin(pool, result) {
  const blob = await drawWinCard(pool, result);
  const file = new File([blob], `gotsquares-${result.period}-winner.png`, { type: 'image/png' });
  const text = `${result.winner.name} won ${result.label} in ${pool.name}! 🏆`;
  const url = shareUrl(pool.slug);
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text, url });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'downloaded';
}
