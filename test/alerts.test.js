import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { isEmail, reminderEmail, winnerEmail } from '../server/alerts.js';

test('email copy names the period, score and payout, and escapes HTML', () => {
  const pool = { slug: 'office-abc123', name: 'Office <Pool>', away_team: 'Chicago', home_team: 'Detroit', price_cents: 500, auto_draw: true };
  const msg = winnerEmail({
    pool, playerName: 'Mike', to: 'mike@example.test',
    result: { label: 'Halftime', amount: 10000, score: { home: 14, away: 10 } },
  });
  assert.equal(msg.subject, "You're the Halftime winner in Office <Pool>");
  assert.match(msg.text, /Score: Chicago 10, Detroit 14/);
  assert.match(msg.text, /Payout: \$100\./);
  assert.match(msg.text, /\/p\/office-abc123/);
  assert.match(msg.html, /Office &lt;Pool&gt;/);
  assert.doesNotMatch(msg.html, /<Pool>/);
  const free = winnerEmail({ pool: { ...pool, price_cents: 0 }, playerName: 'Mike', to: 'm@x.io', result: { label: 'Final', amount: 0, score: { home: 1, away: 0 } } });
  assert.doesNotMatch(free.text, /Payout/);
  const reminder = reminderEmail({ pool, claimed: 63, secsLeft: 2 * 3600, to: 'c@x.io', ownerName: 'Arnold' });
  assert.equal(reminder.subject, 'Office <Pool> has 37 open squares');
  assert.match(reminder.text, /starts in about 2 hours, and 37 of 100 squares are still open/);
  assert.match(reminder.text, /Auto-draw is on/);
  assert.equal(isEmail('  a@b.co '), true);
  assert.equal(isEmail('313-555-0100'), false);
});

test('auto-draw fills, winner emails and board reminders run once each', { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gotsquares-alerts-'));
  const sink = join(dir, 'sent.jsonl');
  await writeFile(sink, '');
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;

  // Stand-in for Resend: record each email instead of sending it.
  const fixture = join(dir, 'email-provider.mjs');
  await writeFile(fixture, `
    import { appendFileSync } from 'node:fs';
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (new URL(url).hostname !== 'api.resend.com') return fetchOriginal(url, options);
      appendFileSync(${JSON.stringify(sink)}, options.body + '\\n');
      return Promise.resolve(Response.json({ id: 'test' }));
    };
  `);
  const app = spawn(process.execPath, ['--import', fixture, 'server/index.js'], {
    env: {
      ...process.env, DATABASE_URL: '', DATA_DIR: dir, PORT: String(port),
      BALLDONTLIE_API_KEY: '', STRIPE_SECRET_KEY: '', RESEND_API_KEY: 're_test_fixture', EMAIL_REPLY_TO: 'help@example.test',
      SESSION_SECRET: 'alerts-test-session', OWNER_EMAIL: 'owner@example.test',
      EMAIL_JOB_MS: '200', WINNER_EMAIL_DELAY_MS: '0', REMINDER_LEAD_MS: String(3 * 3600 * 1000), REMINDER_MIN_AGE_MS: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  app.stdout.on('data', (d) => { logs += d; });
  app.stderr.on('data', (d) => { logs += d; });
  t.after(async () => {
    if (app.exitCode === null && app.signalCode === null) {
      app.kill();
      await once(app, 'exit');
    }
    await rm(dir, { recursive: true, force: true });
  });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false)) break;
    if (attempt === 99 || app.exitCode !== null) assert.fail(`Local app did not start: ${logs}`);
    await wait(100);
  }

  const request = async (path, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
  };
  const post = (path, body, cookie) => request(path, { method: 'POST', body, cookie });
  const sent = async () => (await readFile(sink, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const until = async (check, label) => {
    for (let i = 0; i < 60; i++) {
      if (await check()) return;
      await wait(100);
    }
    assert.fail(`Timed out waiting for ${label}. Logs: ${logs}`);
  };

  const owner = await post('/api/auth/signup', { email: 'owner@example.test', name: 'Arnold', password: 'alerts-test-pass' });
  assert.equal(owner.status, 200);
  const cookie = owner.cookie;
  const board = async (extra) => {
    const r = await post('/api/admin/pools', {
      name: 'Alerts board', league: 'nfl', home: { name: 'Detroit' }, away: { name: 'Chicago' }, priceCents: 500, ...extra,
    }, cookie);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return { admin: `/api/admin/pools/${r.body.slug}`, guest: `/api/pools/${r.body.slug}` };
  };
  const fill = (admin, from, to) => post(`${admin}/squares/bulk`, {
    assignments: Array.from({ length: to - from }, (_, i) => ({ idx: from + i, name: `Player ${from + i}` })),
  }, cookie);

  // Auto-draw: the 100th square, claimed by a guest, draws the numbers and locks the board.
  const auto = await board({ autoDraw: true });
  assert.equal((await fill(auto.admin, 0, 99)).status, 200);
  assert.equal((await request(auto.admin, { cookie })).body.pool.rowDigits, null);
  assert.equal((await post(`${auto.guest}/claim`, { name: 'Winner', contact: 'winner@example.test', indices: [99] })).status, 200);
  let data = (await request(auto.admin, { cookie })).body;
  assert.equal(data.pool.status, 'locked');
  assert.equal(data.pool.rowDigits.length, 10);
  assert.equal(data.audit.some((a) => a.actor === 'auto draw' && a.action === 'draw_numbers'), true);
  assert.equal(data.pool.autoDraw, true);
  assert.equal(data.pool.emailWinners, true);
  assert.equal('emailWinners' in (await request(auto.guest)).body.pool, false);

  // A score that lands on square 99 emails its owner, once.
  const { rowDigits, colDigits } = data.pool;
  const scoreFor = (idx) => ({ home: rowDigits[Math.floor(idx / 10)], away: colDigits[idx % 10] });
  const putScore = (admin, period, s) => request(`${admin}/scores/${period}`, { method: 'PUT', body: s, cookie });
  assert.equal((await putScore(auto.admin, 'q1', scoreFor(99))).status, 200);
  await until(async () => (await sent()).some((m) => m.to[0] === 'winner@example.test'), 'winner email');
  // A square whose player left no email address gets nothing.
  assert.equal((await putScore(auto.admin, 'q2', scoreFor(42))).status, 200);
  await wait(800);
  let mail = await sent();
  assert.equal(mail.length, 1);
  assert.match(mail[0].subject, /End of Q1 winner in Alerts board/);
  assert.match(mail[0].text, /Hi Winner/);
  assert.match(mail[0].text, /Payout: \$100\./);
  assert.deepEqual(mail[0].reply_to, ['help@example.test']);
  data = (await request(auto.admin, { cookie })).body;
  assert.equal(data.audit.filter((a) => a.action === 'winner_email').length, 1);

  // Auto-draw off: a full board waits for the commissioner, until auto-draw is switched on.
  const manual = await board({});
  assert.equal((await fill(manual.admin, 0, 100)).status, 200);
  assert.equal((await request(manual.admin, { cookie })).body.pool.rowDigits, null);
  assert.equal((await request(manual.admin, { method: 'PATCH', body: { autoDraw: true }, cookie })).status, 200);
  assert.equal((await request(manual.admin, { cookie })).body.pool.rowDigits.length, 10);

  // Winner emails switched off for a board: nothing is sent.
  const quiet = await board({ autoDraw: true });
  assert.equal((await request(quiet.admin, { method: 'PATCH', body: { emailWinners: false }, cookie })).status, 200);
  assert.equal((await fill(quiet.admin, 0, 99)).status, 200);
  assert.equal((await post(`${quiet.guest}/claim`, { name: 'Quiet', contact: 'quiet@example.test', indices: [99] })).status, 200);
  const quietDigits = (await request(quiet.admin, { cookie })).body.pool;
  assert.equal((await putScore(quiet.admin, 'q1', { home: quietDigits.rowDigits[9], away: quietDigits.colDigits[9] })).status, 200);

  // A zero-percent quarter records the score without emailing a winner.
  const finalOnly = await board({ payouts: { q1: 0, q2: 0, q3: 0, final: 100 } });
  await post(finalOnly.guest + '/claim', { name: 'Zero', contact: 'zero@example.test', indices: [0] });
  await post(finalOnly.admin + '/draw', {}, cookie);
  const digits = (await request(finalOnly.admin, { cookie })).body.pool;
  assert.equal((await putScore(finalOnly.admin, 'q1', { home: digits.rowDigits[0], away: digits.colDigits[0] })).status, 200);

  // Reminder: a board two hours out with open squares emails the commissioner once.
  const soon = await board({ gameTime: new Date(Date.now() + 2 * 3600 * 1000).toISOString() });
  assert.equal((await fill(soon.admin, 0, 40)).status, 200);
  const later = await board({ gameTime: new Date(Date.now() + 10 * 3600 * 1000).toISOString() });
  assert.equal((await fill(later.admin, 0, 10)).status, 200);
  await until(async () => (await sent()).some((m) => m.to[0] === 'owner@example.test'), 'reminder email');
  await wait(800);
  mail = await sent();
  assert.equal(mail.filter((m) => m.to[0] === 'quiet@example.test').length, 0);
  const reminders = mail.filter((m) => m.to[0] === 'owner@example.test');
  assert.equal(reminders.length, 1);
  assert.equal(reminders[0].subject, 'Alerts board has 60 open squares');
  assert.match(reminders[0].text, /Hi Arnold/);
  assert.equal(mail.length, 2);

  await t.test('prop winners and repeat MVP confirmations email each winner once', async () => {
    const props = await board({ gameType: 'props', config: { questions: [{ prompt: 'Winner?', kind: 'winner', points: 1 }] } });
    const revision = (await request(props.guest)).body.pool.config.revision;
    const saved = await post(props.guest + '/entry', { revision, name: 'Pick', contact: 'pick@example.test', picks: [1], tiebreaker: 44 });
    assert.equal(saved.status, 200);
    await post(props.admin + '/status', { status: 'locked' }, cookie);
    assert.equal((await putScore(props.admin, 'final', { away: 20, home: 24 })).status, 200);
    await until(async () => (await sent()).some(m => m.to[0] === 'pick@example.test'), 'prop winner');
    const candidates = Array.from({ length: 10 }, (_, idx) => 'Candidate ' + idx);
    const mvp = await board({ gameType: 'mvp', config: { candidates } });
    await post(mvp.guest + '/claim', { name: 'Slot', contact: 'slot@example.test', indices: [0] });
    await post(mvp.admin + '/draw', {}, cookie);
    const winner = (await request(mvp.guest)).body.pool.slotMap[0];
    for (let i = 0; i < 2; i++) {
      assert.equal((await post(mvp.admin + '/award', { winner }, cookie)).status, 200);
    }
    await until(async () => (await sent()).some(m => m.to[0] === 'slot@example.test'), 'MVP winner');
    await wait(500);
    const messages = await sent();
    for (const address of ['slot@example.test', 'pick@example.test']) {
      const wins = messages.filter(m => m.to[0] === address);
      assert.equal(wins.length, 1);
      assert.match(wins[0].text, /Payout: \$5\./);
    }
  });
});
