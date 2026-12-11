// Builds the static printable-template pages in web/public.
// Run: node scripts/build-template-pages.mjs  (then render PDFs with scripts/render-printables.py)
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('web/public');
const SITE = 'https://www.gotsquares.com';

const TEMPLATES = [
  { href: '/football-squares-printable.html', title: '100-square football', blurb: 'The classic 10×10 grid with one number per row and column.', img: '/gotsquares-football-squares.webp' },
  { href: '/50-square-football-pool.html', title: '50-square football', blurb: 'For groups of 10 to 25. Each row covers two home-team numbers.', img: '/gotsquares-50-square-football.webp' },
  { href: '/25-square-football-pool.html', title: '25-square football', blurb: 'For small groups. Every square covers four score combinations.', img: '/gotsquares-25-square-football.webp' },
  { href: '/football-squares-with-numbers.html', title: 'With numbers drawn', blurb: 'Random numbers already filled in. Shuffle and print a fresh sheet anytime.', img: '/gotsquares-football-squares.webp' },
  { href: '/basketball-squares-printable.html', title: 'Basketball squares', blurb: 'For pro and college games. College pays at halftime and the final.', img: '/gotsquares-basketball-squares.webp' },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STYLE = `
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; background: radial-gradient(900px 420px at 50% -150px, #203660, #0b1220); color: #e8edf6; font: 16px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
  a { color: inherit; }
  a:focus-visible, button:focus-visible { outline: 3px solid #a7f3d0; outline-offset: 3px; }
  .wrap { max-width: 1080px; margin: auto; padding-inline: clamp(18px, 4vw, 44px); }
  header { display: flex; justify-content: space-between; align-items: center; gap: 14px; padding-block: 20px; flex-wrap: wrap; }
  .brand { display: inline-flex; gap: 9px; align-items: center; text-decoration: none; font-size: 19px; font-weight: 800; }
  .brand img { width: 30px; height: 30px; }
  nav { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
  nav a { text-decoration: none; color: #a9b5ca; font-weight: 600; font-size: 15px; padding: 7px 10px; border-radius: 8px; }
  nav a:hover { color: #e8edf6; background: #172339; }
  nav a.cta { background: #22c55e; color: #052e16; }
  .hero { display: grid; grid-template-columns: 1fr minmax(240px, .8fr); gap: clamp(24px, 5vw, 60px); align-items: center; padding-block: clamp(14px, 5vw, 56px) 34px; }
  h1 { font-size: clamp(34px, 5.6vw, 60px); line-height: 1.05; letter-spacing: -.045em; margin: 0 0 18px; }
  h2 { font-size: clamp(21px, 2.6vw, 26px); margin: 0 0 12px; letter-spacing: -.01em; }
  h3 { font-size: 17px; margin: 0 0 6px; }
  p { margin: 0 0 16px; color: #a9b5ca; }
  .lead { font-size: 18px; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 24px 0 12px; }
  .btn { display: inline-flex; align-items: center; gap: 8px; padding: 11px 16px; border-radius: 10px; border: 1px solid #3a4d74; background: #172339; color: #e8edf6; text-decoration: none; font-weight: 700; font-size: 15px; cursor: pointer; font-family: inherit; }
  .btn:hover { background: #213151; }
  .primary { background: #22c55e; color: #052e16; border-color: #22c55e; }
  .primary:hover { background: #2fd56b; }
  .detail { font-size: 14px; }
  .preview { display: block; width: 100%; padding: 12px; border: 1px solid #31405d; border-radius: 16px; background: #fff; line-height: 0; box-shadow: 0 18px 40px rgba(0,0,0,.35); }
  .preview img { width: 100%; height: auto; }
  section { margin-block: 34px; }
  .panel { padding: 22px 24px; border: 1px solid #263650; border-radius: 14px; background: #131c2f; }
  .panel ol, .panel ul { margin: 0; padding-left: 21px; color: #bac6d9; }
  .panel li + li { margin-top: 7px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; }
  .tcard { display: grid; gap: 8px; padding: 12px; border: 1px solid #263650; border-radius: 14px; background: #131c2f; text-decoration: none; transition: border-color .15s, transform .1s; }
  .tcard:hover { border-color: #3a4d74; transform: translateY(-1px); }
  .tcard[aria-current="page"] { border-color: #22c55e; }
  .tcard img { width: 100%; height: auto; border-radius: 6px; background: #fff; }
  .tcard span { font-size: 13.5px; color: #a9b5ca; line-height: 1.4; }
  .band { display: grid; grid-template-columns: 1fr auto; gap: 20px; align-items: center; padding: 24px; border-radius: 16px; border: 1px solid #1d5c37; background: linear-gradient(180deg, #0f2a1c, #0f1729); }
  .band ul { margin: 0; padding-left: 20px; color: #bbf7d0; }
  .band li + li { margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; font-size: 15px; }
  th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #263650; }
  th { color: #a9b5ca; font-size: 12px; letter-spacing: .08em; text-transform: uppercase; }
  details { border-bottom: 1px solid #263650; padding: 12px 0; }
  details summary { cursor: pointer; font-weight: 700; }
  details p { margin: 8px 0 0; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 4px 0 16px; }
  .seg { display: inline-flex; border: 1px solid #3a4d74; border-radius: 10px; overflow: hidden; }
  .seg button { background: #0b1220; color: #a9b5ca; border: 0; padding: 9px 14px; font-weight: 700; font-family: inherit; font-size: 14px; cursor: pointer; }
  .seg button[aria-pressed="true"] { background: #0d2a1a; color: #bbf7d0; }
  footer { color: #a9b5ca; font-size: 14px; padding-block: 30px 40px; border-top: 1px solid #1c2840; margin-top: 40px; display: flex; flex-wrap: wrap; gap: 8px 18px; }
  footer a { text-decoration: none; }
  footer a:hover { color: #e8edf6; }
  @media (max-width: 720px) {
    .hero { grid-template-columns: 1fr; }
    .band { grid-template-columns: 1fr; }
    nav a:not(.cta) { display: none; }
  }
`;

function page({ file, title, description, h1, body, extraHead = '', script = '' }) {
  const url = `${SITE}/${file}`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${url}" />
  <link rel="icon" href="/icon.svg" type="image/svg+xml" />
  <meta name="theme-color" content="#0b1220" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="GotSquares" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:url" content="${url}" />
  <meta property="og:image" content="${SITE}/og.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="GotSquares: run your squares pool from your phone" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${SITE}/og.png" />
  ${extraHead}
  <style>${STYLE}</style>
<!-- Cloudflare Web Analytics: cookieless visit counts -->
<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "a188917305ab469bb81ff0795173d0d7"}'></script>
</head>
<body>
  <div class="wrap">
    <header class="no-print">
      <a class="brand" href="/"><img src="/icon.svg" alt="" />GotSquares</a>
      <nav aria-label="Main">
        <a href="/football-squares-printable.html">Templates</a>
        <a href="/how-to-play-football-squares.html">How to play</a>
        <a class="cta" href="/signup">Create a free board</a>
      </nav>
    </header>
    <main>
      ${body.replace('%%H1%%', `<h1>${esc(h1)}</h1>`)}
      ${moreTemplates(file)}
      ${onlineBand()}
    </main>
    <footer class="no-print">
      <span>© ${new Date().getFullYear()} OpsCopilot Technologies</span>
      <a href="/">GotSquares home</a>
      <a href="/how-to-play-football-squares.html">How to play squares</a>
      <a href="/terms">Terms</a>
      <a href="/privacy">Privacy</a>
      <a href="mailto:myopscopilot@outlook.com?subject=GotSquares%20help">Contact</a>
    </footer>
  </div>
  ${script}
</body>
</html>
`;
}

function moreTemplates(current) {
  const cards = TEMPLATES.map((t) => {
    const here = t.href === `/${current}`;
    return `<a class="tcard" href="${t.href}"${here ? ' aria-current="page"' : ''}><img src="${t.img}" width="660" height="498" alt="" loading="lazy" /><h3>${esc(t.title)}</h3><span>${esc(t.blurb)}</span></a>`;
  }).join('\n        ');
  return `<section class="no-print" aria-labelledby="more">
        <h2 id="more">Free squares templates</h2>
        <div class="cards">
        ${cards}
        </div>
      </section>`;
}

function onlineBand() {
  return `<section class="band no-print">
        <div>
          <h2>Skip the paper: run it online</h2>
          <ul>
            <li>Share one link. Players pick squares from their phones, no app or account.</li>
            <li>Numbers are drawn fairly, with a public random seed anyone can check.</li>
            <li>Live scores fill in the winners every quarter. You track who has paid.</li>
          </ul>
        </div>
        <a class="btn primary" href="/signup">Create a free board</a>
      </section>`;
}

function hero({ intro, pdf, img, alt, extraButtons = '', detail }) {
  return `<section class="hero">
        <div>
          %%H1%%
          <p class="lead">${intro}</p>
          <div class="actions">
            <a class="btn primary" href="${pdf}" download>Download the free PDF</a>
            ${extraButtons}
          </div>
          <p class="detail">${detail || 'One US Letter page, landscape. No signup needed to download.'}</p>
        </div>
        <a class="preview" href="${pdf}" aria-label="Open the printable PDF"><img src="${img}" width="660" height="498" alt="${esc(alt)}" /></a>
      </section>`;
}

const steps = (items) => `<section class="panel"><h2>How to use this sheet</h2><ol>${items.map((i) => `<li>${i}</li>`).join('')}</ol></section>`;

const pages = [];

pages.push({
  file: 'football-squares-printable.html',
  title: 'Free Printable Football Squares Grid (10×10) | GotSquares',
  description: 'Download a free printable 100-square football grid for the playoffs or the big game. Print the blank PDF, get one with numbers drawn, or make a shareable online board.',
  h1: 'Free printable football squares',
  body: hero({
    intro: 'A blank 10×10 grid for the playoffs, the championship game or any football watch party. Print one page and write in your teams.',
    pdf: '/gotsquares-football-squares.pdf',
    img: '/gotsquares-football-squares.webp',
    alt: 'Blank 100-square football grid with away and home team labels and payout boxes',
    extraButtons: '<a class="btn" href="/football-squares-with-numbers.html">Print one with numbers drawn</a>',
  }) + steps([
    'Write the away team across the top and the home team down the side. Have guests write their names in open squares.',
    'When every square is taken, draw the digits 0 through 9 for each side and write them in the boxes, using each digit once per side.',
    'At the end of the 1st quarter, halftime, the 3rd quarter and the final, find the square where the last digits of both scores meet. That square wins.',
    'Not enough people for 100 squares? Use the <a href="/50-square-football-pool.html">50-square</a> or <a href="/25-square-football-pool.html">25-square</a> version.',
  ]),
});

pages.push({
  file: '50-square-football-pool.html',
  title: 'Free Printable 50-Square Football Pool Template | GotSquares',
  description: 'A free printable 50-square football pool sheet for groups of 10 to 25 people. Each row covers two home-team numbers, so every square has two chances per quarter.',
  h1: 'Free 50-square football pool template',
  body: hero({
    intro: 'Half the squares of a classic board, so it fills up with a smaller group. Each square covers two score combinations every quarter.',
    pdf: '/gotsquares-50-square-football.pdf',
    img: '/gotsquares-50-square-football.webp',
    alt: '50-square football pool sheet with 10 columns and 5 rows, two numbers per row',
    extraButtons: '<a class="btn" href="/football-squares-with-numbers.html?size=50">Print with numbers drawn</a>',
  }) + steps([
    'Write the away team across the top (10 columns) and the home team down the side (5 rows). Sell the 50 squares.',
    'Draw the digits 0 through 9 for the columns, one per column. Then draw 0 through 9 for the rows, two per row.',
    'Each square wins when the away team’s last digit matches its column and the home team’s last digit is either of its row’s two numbers.',
    'Because each square covers two combinations, a 50-square pool pays out just as often as a 100-square one.',
  ]),
});

pages.push({
  file: '25-square-football-pool.html',
  title: 'Free Printable 25-Square Football Pool Template | GotSquares',
  description: 'A free printable 25-square football pool for small groups of 5 to 15. Every row and column gets two numbers, so each square covers four winning score combinations.',
  h1: 'Free 25-square football pool template',
  body: hero({
    intro: 'The easiest board to fill. With only 25 squares, every row and column gets two numbers, so each square has four ways to win each quarter.',
    pdf: '/gotsquares-25-square-football.pdf',
    img: '/gotsquares-25-square-football.webp',
    alt: '25-square football pool sheet, a 5 by 5 grid with two numbers per row and column',
    extraButtons: '<a class="btn" href="/football-squares-with-numbers.html?size=25">Print with numbers drawn</a>',
  }) + steps([
    'Write the away team across the top and the home team down the side. Sell the 25 squares.',
    'Draw the digits 0 through 9 for each side and write two digits in each row and column box.',
    'A square wins when both teams’ last digits match one of the two numbers in its row and in its column.',
    'Great for families, small offices or a second pool alongside a full 100-square board.',
  ]),
});

pages.push({
  file: 'basketball-squares-printable.html',
  title: 'Free Printable Basketball Squares Template (Pro and College) | GotSquares',
  description: 'A free printable 10×10 basketball squares sheet for pro and college games. Works for tournament brackets and big rivalry nights. College games pay out at halftime and the final.',
  h1: 'Free printable basketball squares',
  body: hero({
    intro: 'The same squares game, built for basketball. Pro games pay out every quarter. College games play two halves, so they pay at halftime and the final.',
    pdf: '/gotsquares-basketball-squares.pdf',
    img: '/gotsquares-basketball-squares.webp',
    alt: 'Blank 100-square basketball grid with away and home team labels',
    extraButtons: '<a class="btn" href="/football-squares-with-numbers.html?sport=basketball">Print with numbers drawn</a>',
  }) + steps([
    'Write the away and home teams on the sheet and sell the squares.',
    'Draw the digits 0 through 9 for each side once the board is full.',
    'Use the last digit of each team’s score. Basketball scores move fast, so a few squares tend to win more than once.',
    'For college games, split the pot between halftime and the final, for example 50/50 or 40/60.',
  ]),
});

pages.push({
  file: 'football-squares-with-numbers.html',
  title: 'Football Squares Template with Random Numbers (Printable) | GotSquares',
  description: 'Print a football squares sheet with random numbers already drawn. Pick 100, 50 or 25 squares, shuffle as many times as you like, then print or save as PDF.',
  h1: 'Football squares with numbers drawn',
  extraHead: '<link rel="stylesheet" href="/printables/sheet.css" />',
  body: `<section style="padding-top:clamp(10px,3vw,30px)">
        <div class="no-print">
          %%H1%%
          <p class="lead">Skip the hat full of paper scraps. Every sheet gets freshly shuffled digits, and you can reshuffle until you print.</p>
          <div class="controls">
            <div class="seg" role="group" aria-label="Board size">
              <button type="button" data-size="100">100</button><button type="button" data-size="50">50</button><button type="button" data-size="25">25</button>
            </div>
            <div class="seg" role="group" aria-label="Sport">
              <button type="button" data-sport="football">Football</button><button type="button" data-sport="basketball">Basketball</button>
            </div>
          </div>
          <div class="controls">
            <button type="button" class="btn" id="shuffle">Shuffle numbers</button>
            <button type="button" class="btn primary" id="print">Print or save as PDF</button>
          </div>
          <p class="detail">Tip: draw the numbers after the squares are sold so nobody can pick their favorite combinations. The draw code in the corner shows this was a fresh shuffle.</p>
        </div>
        <div class="sheet-frame" id="frame"><div class="sheet-pad" id="sheet"></div></div>
      </section>`,
  script: `<script src="/printables/sheet.js"></script>
  <script>
    (function () {
      var q = new URLSearchParams(location.search);
      var state = { size: [100, 50, 25].indexOf(Number(q.get('size'))) >= 0 ? Number(q.get('size')) : 100, sport: q.get('sport') === 'basketball' ? 'basketball' : 'football' };
      var frame = document.getElementById('frame');
      var el = document.getElementById('sheet');
      function draw() {
        GotSquaresSheet.renderSheet(el, { size: state.size, sport: state.sport, numbers: GotSquaresSheet.drawNumbers() });
        document.querySelectorAll('[data-size]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.size) === state.size)); });
        document.querySelectorAll('[data-sport]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.sport === state.sport)); });
        var img = el.querySelector('img');
        if (img && !img.complete) img.onload = function () { GotSquaresSheet.fitSheet(frame); };
        GotSquaresSheet.fitSheet(frame);
        var u = new URL(location.href); u.searchParams.set('size', state.size); if (state.sport === 'basketball') u.searchParams.set('sport', 'basketball'); else u.searchParams.delete('sport');
        history.replaceState(null, '', u);
      }
      document.querySelectorAll('[data-size]').forEach(function (b) { b.onclick = function () { state.size = Number(b.dataset.size); draw(); }; });
      document.querySelectorAll('[data-sport]').forEach(function (b) { b.onclick = function () { state.sport = b.dataset.sport; draw(); }; });
      document.getElementById('shuffle').onclick = draw;
      document.getElementById('print').onclick = function () { window.print(); };
      window.addEventListener('resize', function () { GotSquaresSheet.fitSheet(frame); });
      window.addEventListener('beforeprint', function () { el.style.transform = 'none'; });
      window.addEventListener('afterprint', function () { GotSquaresSheet.fitSheet(frame); });
      draw();
    })();
  </script>
  <style>@media print { .wrap { padding: 0 !important; max-width: none !important; } main > section { margin: 0 !important; padding: 0 !important; } }</style>`,
});

const FAQ = [
  ['How do football squares work?', 'A 10×10 grid gives 100 squares. Players claim squares, then the digits 0 through 9 are randomly assigned to each side of the grid. At the end of each quarter, the square where the last digit of each team’s score meets wins that period.'],
  ['When should the numbers be drawn?', 'After every square is claimed. Drawing first lets people pick the best combinations, such as 0 and 7, which defeats the point of the game.'],
  ['What are the best and worst squares?', 'In football, combinations with 0, 3 and 7 come up most often because of field goals and touchdowns. Squares with 2, 5 and 9 rarely win. That is why random numbers keep the game fair.'],
  ['How should a squares pool pay out?', 'A common split is 20% each for the 1st quarter, halftime and 3rd quarter, and 40% for the final. Some pools pay 25% per quarter, or 50/50 at halftime and the final.'],
  ['What if a winning square was never claimed?', 'Decide this before the game. Popular options are rolling that money into the next period, splitting it among all players, or giving it to the final-score winner.'],
  ['Does overtime count?', 'Usually the final score, including overtime, decides the final winner. Some pools add a separate payout for the end of regulation.'],
  ['What if we do not have 100 people?', 'Let people buy multiple squares, or use a 50-square or 25-square board where each square covers more number combinations.'],
  ['Can we run squares online instead of on paper?', 'Yes. GotSquares lets you share one link where players claim squares from their phones, draws the numbers fairly and fills in winners from live scores.'],
];

pages.push({
  file: 'how-to-play-football-squares.html',
  title: 'How to Play Football Squares: Rules, Payouts and Tips | GotSquares',
  description: 'Football squares rules in plain English: how to set up the grid, draw numbers, pick winners each quarter, split the pot, and handle overtime and unclaimed squares.',
  h1: 'How to play football squares',
  extraHead: `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  })}</script>`,
  body: `<section style="padding-top:clamp(10px,3vw,30px);max-width:760px">
        %%H1%%
        <p class="lead">Squares is the simplest way to make any game more fun. Nobody needs to know football, and everyone has a shot every quarter.</p>
        <div class="actions"><a class="btn primary" href="/football-squares-printable.html">Get a free printable grid</a><a class="btn" href="/signup">Run it online free</a></div>
      </section>
      <section class="panel" style="max-width:760px">
        <h2>The rules in four steps</h2>
        <ol>
          <li><strong>Set up the grid.</strong> Draw or print a 10×10 grid. Write one team across the top and the other down the side.</li>
          <li><strong>Sell the squares.</strong> Players write their names in open squares. Many pools charge a set amount per square, and people can buy more than one.</li>
          <li><strong>Draw the numbers.</strong> Once every square is taken, randomly assign the digits 0 through 9 across the top and down the side, each digit once per side.</li>
          <li><strong>Find the winners.</strong> At the end of each quarter, take the last digit of each team’s score. The square where those two digits meet wins. If the score is 17 to 10, the square at 7 and 0 wins.</li>
        </ol>
      </section>
      <section style="max-width:760px">
        <h2>Example payout split</h2>
        <p>With 100 squares at $10 each, the pot is $1,000. Here is the most common split:</p>
        <table>
          <thead><tr><th>Period</th><th>Share</th><th>Payout</th></tr></thead>
          <tbody>
            <tr><td>End of 1st quarter</td><td>20%</td><td>$200</td></tr>
            <tr><td>Halftime</td><td>20%</td><td>$200</td></tr>
            <tr><td>End of 3rd quarter</td><td>20%</td><td>$200</td></tr>
            <tr><td>Final score</td><td>40%</td><td>$400</td></tr>
          </tbody>
        </table>
        <p class="detail" style="margin-top:10px">Scores are cumulative: halftime uses the score at the half, not just the 2nd quarter’s points.</p>
      </section>
      <section style="max-width:760px">
        <h2>Smaller groups</h2>
        <p>Not every party has 100 people. On a <a href="/50-square-football-pool.html">50-square board</a>, each row gets two numbers, so every square covers two combinations. On a <a href="/25-square-football-pool.html">25-square board</a>, every row and column gets two numbers, so each square covers four.</p>
        <h2 style="margin-top:26px">House rules to agree on first</h2>
        <ul style="color:#bac6d9;padding-left:21px">
          <li><strong>Unclaimed winners:</strong> roll the money forward, split it, or give it to the final winner.</li>
          <li><strong>Reverse winners:</strong> some pools pay a smaller amount to the square with the digits flipped.</li>
          <li><strong>Overtime:</strong> most pools count the final score including overtime.</li>
          <li><strong>Payment:</strong> collect before the numbers are drawn so there are no surprises.</li>
        </ul>
      </section>
      <section style="max-width:760px">
        <h2>Common questions</h2>
        ${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n        ')}
      </section>
      <p class="detail" style="max-width:760px">Rules for pools that involve money vary by state and country. Check what applies where you live.</p>`,
});

for (const p of pages) {
  fs.writeFileSync(path.join(OUT, p.file), page(p));
  console.log('wrote', p.file);
}

const urls = ['/', ...pages.map((p) => `/${p.file}`)];
fs.writeFileSync(
  path.join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url>\n    <loc>${SITE}${u}</loc>\n  </url>`).join('\n')}\n</urlset>\n`,
);
console.log('wrote sitemap.xml with', urls.length, 'urls');
