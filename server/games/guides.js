const guides = {
  'point-differential-football-pool': {
    type: 'margin', title: 'Point differential football pool',
    intro: 'Play with 11, 21 or 31 slots. Each guest draws a winning margin, from an away lead through a tie to a home lead.',
    example: 'Detroit leads Chicago 17 to 14 at halftime. If Detroit is home, Home by 3 wins. On a 21-slot board, Home by 10+ covers every home lead of ten or more.',
    steps: ['Choose a matchup and a range.', 'Share the board. Each guest takes an open slot.', 'Draw the margins and follow each period’s winner on the board.'],
  },
  'super-bowl-mvp-pool': {
    type: 'mvp', title: 'Super Bowl MVP draw',
    intro: 'Give every guest a player to root for. Each slot draws one candidate or The field.',
    example: 'Your slot draws The field. You win if the award goes to anyone outside the list. Guests can verify the draw from their phones.',
    steps: ['Choose 10 to 30 candidates before guests join.', 'Share the link and draw the players once claims close.', 'Select the award winner to reveal the winning slot.'],
  },
  'super-bowl-prop-sheet': {
    type: 'props', title: 'Super Bowl prop sheet',
    intro: 'Make predictions about the game, the coin toss and the celebration. Start with 10 or 20 questions and customize your sheet.',
    example: 'Two guests finish with 15 points. Their predicted totals are 41 and 48. If the final score is 24 to 20, the guest who guessed 41 wins by one point of accuracy.',
    steps: ['Edit the questions before the first entry.', 'Share one link. Picks stay private until the sheet locks.', 'Game scores grade score-based picks. The host grades custom questions and the leaderboard updates.'],
  },
};

export function installGuides(app) {
  for (const [slug, guide] of Object.entries(guides)) {
    app.get('/' + slug + '.html', (req, res) => {
      const { title, intro, steps, example, type } = guide;
      res.type('html').send(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Free printable and online game | GotSquares</title>
<link rel="canonical" href="https://www.gotsquares.com/${slug}.html">
<meta name="description" content="${intro} Download a free printable or try the online demo.">
<style>
body{background:#0b1220;color:#e8edf6;font:17px/1.55 system-ui;margin:0}
main{max-width:680px;margin:auto;padding:32px 20px}h1{font-size:clamp(34px,7vw,58px);line-height:1.05}
h2{font-size:21px}a{color:#90eeb2}img{vertical-align:middle;margin-right:8px}
header a,nav a{text-decoration:none;font-weight:700}nav{display:flex;flex-wrap:wrap;gap:10px;margin:28px 0}
nav a,aside{padding:12px 16px;border:1px solid #354460;background:#131c2f;border-radius:12px}
nav a:first-child{color:#052e16;background:#22c55e}li{margin:.6em 0}aside{margin:22px 0}
</style></head>
<body><main><header><a href="/"><img src="/icon.svg" width="32" alt="">GotSquares</a></header>
<h1>${title}</h1><p>${intro}</p>
<nav><a href="/demo/${type}">Try the demo</a><a href="/${slug}.pdf" download>Download free PDF</a></nav>
<h2>How to play</h2><ol>${steps.map(step => '<li>' + step + '</li>').join('')}</ol>
<aside>${example}</aside>
<p>Friends can play from a phone without an account. Add more games to the same party and share one QR code.</p>
<a href="${req.user ? '/admin/new' : '/signup'}">Create a board →</a></main></body></html>`);
    });
  }
}
