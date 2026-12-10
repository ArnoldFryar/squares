/* GotSquares printable sheet renderer.
   renderSheet(el, { size: 100 | 50 | 25, sport: 'football' | 'basketball', numbers: null | { rows, cols, code } })
   100 = 10x10, 50 = 5 rows x 10 columns (home digits in pairs), 25 = 5x5 (both sides in pairs). */
(function () {
  const SHAPES = {
    100: { rows: 10, cols: 10 },
    50: { rows: 5, cols: 10 },
    25: { rows: 5, cols: 5 },
  };

  function shuffleDigits() {
    const a = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const rnd = new Uint32Array(10);
    crypto.getRandomValues(rnd);
    for (let i = a.length - 1; i > 0; i--) {
      const j = rnd[i] % (i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function drawNumbers() {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    return { rows: shuffleDigits(), cols: shuffleDigits(), code, at: new Date() };
  }

  // Split ten digits across n header cells (10 -> singles, 5 -> pairs).
  const groups = (digits, n) => Array.from({ length: n }, (_, i) => digits.slice((i * 10) / n, ((i + 1) * 10) / n));

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

  function digitCell(group, numbered) {
    const pair = group.length > 1;
    const inner = numbered
      ? group.map((d) => `<span>${d}</span>`).join('<span class="dot">·</span>')
      : group.map(() => '<span class="blank"></span>').join('');
    return `<div class="sh-digit${pair ? ' pair' : ''}">${inner}</div>`;
  }

  function renderSheet(el, opts) {
    const size = SHAPES[opts.size] ? opts.size : 100;
    const { rows, cols } = SHAPES[size];
    const sport = opts.sport === 'basketball' ? 'basketball' : 'football';
    const nums = opts.numbers || null;
    const rowGroups = groups(nums ? nums.rows : Array(10).fill(null), rows);
    const colGroups = groups(nums ? nums.cols : Array(10).fill(null), cols);

    const title = sport === 'basketball' ? 'Basketball Squares' : 'Football Squares';
    const sub = `${size}-square board${size === 100 ? '' : ` · ${size === 50 ? 'home team gets 2 numbers per row' : '2 numbers per row and column'}`}`;
    const cornerText = nums
      ? `Draw #${esc(nums.code)}<br/>${nums.at ? esc(nums.at.toLocaleDateString()) : ''}`
      : 'Fill in numbers<br/>0–9 after<br/>squares are sold';

    const parts = [];
    parts.push(`<div class="sh-corner" style="grid-row:1 / span 2;grid-column:1 / span 2">${cornerText}</div>`);
    parts.push('<div class="sh-away" style="grid-row:1">AWAY TEAM <span class="sh-teamline"></span></div>');
    colGroups.forEach((g, c) => {
      parts.push(digitCell(g, !!nums).replace('class="sh-digit', `style="grid-row:2;grid-column:${c + 3}" class="sh-digit`));
    });
    parts.push('<div class="sh-home" style="grid-column:1"><div>HOME TEAM <span class="sh-teamline"></span></div></div>');
    let n = 1;
    for (let r = 0; r < rows; r++) {
      parts.push(digitCell(rowGroups[r], !!nums).replace('class="sh-digit', `style="grid-row:${r + 3};grid-column:2" class="sh-digit`));
      for (let c = 0; c < cols; c++) {
        parts.push(`<div class="sh-cell" style="grid-row:${r + 3};grid-column:${c + 3}"><i>${n++}</i></div>`);
      }
    }

    const periods = [['Q1', 'End of 1st'], ['HALF', 'Halftime'], ['Q3', 'End of 3rd'], ['FINAL', 'Final score']];
    const boxes = periods
      .map(([k, label]) => `<div class="sh-box"><b>${k}</b><div class="ln">${label} <span></span></div><div class="ln">Winner <span></span></div><div class="ln">$ <span></span></div></div>`)
      .join('');
    const note = sport === 'basketball'
      ? 'College basketball plays halves: pay out at Halftime and Final only. Winners use the last digit of each team’s score.'
      : 'Winners use the last digit of each team’s score at the end of each period. Final includes overtime.';

    const rowW = rows < 10 ? '0.66in' : '0.42in';
    el.innerHTML = `
      <div class="sheet" data-size="${size}" data-sport="${sport}">
        <div class="sh-head">
          <div class="sh-title">${title}<small>${sub}</small></div>
          <div class="sh-fields">
            <div class="sh-field">Game <span></span></div>
            <div class="sh-field short">Date <span></span></div>
            <div class="sh-field short">$ / square <span></span></div>
          </div>
        </div>
        <div class="sh-body">
          <div class="sh-grid" style="grid-template-columns:0.36in ${rowW} repeat(${cols}, 1fr);grid-template-rows:0.34in ${size === 25 ? '0.42in' : '0.4in'} repeat(${rows}, 1fr)">
            ${parts.join('')}
          </div>
        </div>
        <div class="sh-foot">
          <div class="sh-pay">
            <div class="sh-pay-boxes">${boxes}</div>
            <div class="sh-note">${note}</div>
          </div>
          <div class="sh-qr"><img src="/printables/qr.svg" alt="" /><div><b>Skip the paper</b>Scan to run this pool free online. Players pick squares from their phones and scores fill in live.<br/>gotsquares.com</div></div>
        </div>
      </div>`;
  }

  // Scale a sheet inside .sheet-frame to fit the frame's width.
  function fitSheet(frame) {
    const pad = frame.querySelector('.sheet-pad');
    if (!pad) return;
    const scale = Math.min(1, frame.clientWidth / pad.offsetWidth);
    pad.style.transform = `scale(${scale})`;
    frame.style.height = `${pad.offsetHeight * scale}px`;
  }

  window.GotSquaresSheet = { renderSheet, drawNumbers, fitSheet };
})();
