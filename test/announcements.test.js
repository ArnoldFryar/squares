import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { announcementEmail } from '../server/alerts.js';

test('announcement email escapes the message, keeps line breaks and carries unsubscribe links', () => {
  const msg = announcementEmail({
    pool: { slug: 'office-abc', name: 'Office <Pool>' }, body: 'Numbers at 12:45\n<b>Pay up</b>', author: 'Arnold',
    to: 'p@example.test', unsubscribeUrl: 'https://x.test/p/office-abc/unsubscribe?k=a&t=b', oneClickUrl: 'https://x.test/api/pools/office-abc/unsubscribe?k=a&t=b',
  });
  assert.equal(msg.subject, 'Update from Office <Pool>');
  assert.match(msg.text, /Arnold posted an update on Office <Pool>:\n\nNumbers at 12:45\n<b>Pay up<\/b>/);
  assert.match(msg.html, /Numbers at 12:45<br>&lt;b&gt;Pay up&lt;\/b&gt;/);
  assert.doesNotMatch(msg.html, /<b>Pay up/);
  assert.equal(msg.headers['List-Unsubscribe'], '<https://x.test/api/pools/office-abc/unsubscribe?k=a&t=b>');
  assert.equal(msg.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  assert.match(msg.text, /Stop updates from this board: https:\/\/x\.test\/p\/office-abc\/unsubscribe/);
});

test('commissioner announcements: opt-in, pinning, email, unsubscribe and daily cap', { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gotsquares-announce-'));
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
      SESSION_SECRET: 'announce-test-session', OWNER_EMAIL: 'owner@example.test',
      EMAIL_JOB_MS: '60000', ANNOUNCE_SEND_GAP_MS: '0', SITE_URL: base,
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

  const owner = await post('/api/auth/signup', { email: 'owner@example.test', name: 'Arnold', password: 'announce-test-pass' });
  assert.equal(owner.status, 200);
  const cookie = owner.cookie;
  const created = await post('/api/admin/pools', { name: 'Announce board', league: 'nfl', home: { name: 'Detroit' }, away: { name: 'Chicago' }, priceCents: 500 }, cookie);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const admin = `/api/admin/pools/${created.body.slug}`;
  const guest = `/api/pools/${created.body.slug}`;
  const announce = (body, email) => post(`${admin}/announcements`, { body, email }, cookie);

  // Only players who leave an email and opt in are subscribed.
  assert.equal((await post(`${guest}/claim`, { name: 'Jess', contact: 'jess@example.test', updates: true, indices: [1, 2] })).status, 200);
  assert.equal((await post(`${guest}/claim`, { name: 'Mike', contact: 'mike@example.test', updates: false, indices: [3] })).status, 200);
  assert.equal((await post(`${guest}/claim`, { name: 'Tony', contact: '313-555-0100', updates: true, indices: [4] })).status, 200);
  let data = (await request(admin, { cookie })).body;
  assert.equal(data.announcements.subscribers, 1);
  assert.equal(data.announcements.emailsLeftToday, 3);

  // Guests can't post, and empty messages are refused.
  assert.equal((await post(`${admin}/announcements`, { body: 'hi' })).status, 401);
  assert.equal((await announce('   ', false)).status, 400);

  // Posting pins it on the public board and emails the one subscriber, with replies to the commissioner.
  assert.equal((await announce('Numbers get drawn at 12:45.\n\n\n\nVenmo me by Saturday.', true)).status, 200);
  const pub = (await request(guest)).body.pool.announcement;
  assert.equal(pub.body, 'Numbers get drawn at 12:45.\n\nVenmo me by Saturday.');
  assert.equal(pub.author, 'Arnold');
  await until(async () => (await sent()).length === 1, 'announcement email');
  await until(async () => (await request(admin, { cookie })).body.audit.some((a) => a.action === 'announcement_email'), 'send log');
  const [mail] = await sent();
  assert.deepEqual(mail.to, ['jess@example.test']);
  assert.deepEqual(mail.reply_to, ['owner@example.test']);
  assert.equal(mail.subject, 'Update from Announce board');
  data = (await request(admin, { cookie })).body;
  assert.equal(data.announcements.history[0].emailed, 1);
  assert.equal(data.announcements.emailsLeftToday, 2);
  assert.equal(data.squares.find((s) => s.idx === 1).contact, 'jess@example.test');

  // A new announcement replaces the pinned one.
  assert.equal((await announce('Board is full!', false)).status, 200);
  assert.equal((await request(guest)).body.pool.announcement.body, 'Board is full!');
  assert.equal((await request(admin, { cookie })).body.announcements.history.filter((a) => !a.cleared).length, 1);

  // Unsubscribe: a bad token fails; the one-click link from the email works and is logged.
  const oneClick = mail.headers['List-Unsubscribe'].slice(1, -1);
  const u = new URL(oneClick);
  assert.equal(u.pathname, `/api/pools/${created.body.slug}/unsubscribe`);
  assert.equal((await post(`${u.pathname}?k=${u.searchParams.get('k')}&t=nope`, {})).status, 400);
  const res = await fetch(oneClick, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(res.status, 200);
  data = (await request(admin, { cookie })).body;
  assert.equal(data.announcements.subscribers, 0);
  assert.equal(data.audit.some((a) => a.action === 'unsubscribe' && a.detail.player === 'Jess'), true);
  assert.match(mail.text, new RegExp(`/p/${created.body.slug}/unsubscribe\\?k=`));

  // Daily cap on emailed announcements.
  assert.equal((await announce('Two', true)).status, 200);
  assert.equal((await announce('Three', true)).status, 200);
  const capped = await announce('Four', true);
  assert.equal(capped.status, 429);
  assert.match(capped.body.error, /up to 3 announcements a day/);
  assert.equal((await announce('Four, board only', false)).status, 200);

  // Removing it clears the board.
  assert.equal((await request(`${admin}/announcements`, { method: 'DELETE', cookie })).status, 200);
  assert.equal((await request(guest)).body.pool.announcement, null);
  await wait(300);
  assert.equal((await sent()).length, 1);
});
