import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

// Starts the app on its own port and data folder. stop() kills it the way a crash or redeploy would.
async function startApp(t, { dir, env, imports = [] }) {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const app = spawn(process.execPath, [...imports.flatMap((f) => ['--import', f]), 'server/index.js'], {
    env: {
      ...process.env, DATABASE_URL: '', DATA_DIR: dir, PORT: String(port), BALLDONTLIE_API_KEY: '',
      SESSION_SECRET: 'recovery-test-session', OWNER_EMAIL: 'owner@example.test', POLL_MS: '60000', ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const state = { logs: '' };
  app.stdout.on('data', (d) => { state.logs += d; });
  app.stderr.on('data', (d) => { state.logs += d; });
  const stop = async (signal = 'SIGKILL') => {
    if (app.exitCode === null && app.signalCode === null) {
      app.kill(signal);
      await once(app, 'exit');
    }
  };
  t.after(() => stop());
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false)) break;
    if (attempt === 99 || app.exitCode !== null) assert.fail(`Local app did not start: ${state.logs}`);
    await wait(100);
  }
  const request = async (path, { method = 'GET', body, cookie, headers = {}, raw } = {}) => {
    const response = await fetch(base + path, {
      method,
      headers: { ...(body || raw ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      ...(raw ? { body: raw } : body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
  };
  const post = (path, body, cookie) => request(path, { method: 'POST', body, cookie });
  return { base, request, post, stop, state };
}

const until = async (check, label, state) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await wait(100);
  }
  assert.fail(`Timed out waiting for ${label}. Logs: ${state.logs}`);
};

test('a board filled before payment auto-draws once the payment comes through', { timeout: 30_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gotsquares-paid-draw-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const webhookSecret = 'whsec_local_test_secret';
  const env = { STRIPE_SECRET_KEY: 'sk_test_no_external_checkout', STRIPE_WEBHOOK_SECRET: webhookSecret, FREE_BOARDS: '0', RESEND_API_KEY: '' };
  const { request, post, stop, state } = await startApp(t, { dir, env });
  const commissioner = await post('/api/auth/signup', { email: 'commissioner@example.test', password: 'paid-draw-test-pass' });
  assert.equal(commissioner.status, 200);
  const { cookie } = commissioner;
  const created = await post('/api/admin/pools', {
    name: 'Set up first', league: 'nfl', home: { name: 'Detroit' }, away: { name: 'Chicago' }, autoDraw: true,
  }, cookie);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.activated, false);
  const admin = `/api/admin/pools/${created.body.slug}`;

  // The commissioner fills every square before paying. Nothing draws on an inactive board.
  const fill = await post(`${admin}/squares/bulk`, {
    assignments: Array.from({ length: 100 }, (_, idx) => ({ idx, name: `Player ${idx}` })),
  }, cookie);
  assert.equal(fill.status, 200, JSON.stringify(fill.body));
  assert.equal((await request(admin, { cookie })).body.pool.rowDigits, null);

  // Stripe confirms the payment through a signed webhook. This is the only board, so its id is 1.
  const payload = JSON.stringify({
    id: 'evt_local_test', object: 'event', type: 'checkout.session.completed',
    data: { object: { id: 'cs_local_test', object: 'checkout.session', payment_status: 'paid', metadata: { pool_id: '1' } } },
  });
  const ts = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', webhookSecret).update(`${ts}.${payload}`).digest('hex');
  const hook = await request('/api/stripe/webhook', { method: 'POST', raw: payload, headers: { 'stripe-signature': `t=${ts},v1=${sig}` } });
  assert.equal(hook.status, 200, state.logs);

  const data = (await request(admin, { cookie })).body;
  assert.equal(data.pool.activated, true);
  assert.equal(data.pool.status, 'locked');
  assert.equal(data.pool.rowDigits.length, 10);
  assert.equal(data.audit.filter((a) => a.actor === 'auto draw' && a.action === 'draw_numbers').length, 1);

  // Stripe can deliver the same event again. The numbers stay as first drawn.
  const again = await request('/api/stripe/webhook', { method: 'POST', raw: payload, headers: { 'stripe-signature': `t=${ts},v1=${sig}` } });
  assert.equal(again.status, 200);
  const after = (await request(admin, { cookie })).body;
  assert.deepEqual(after.pool.rowDigits, data.pool.rowDigits);
  assert.equal(after.audit.filter((a) => a.action === 'draw_numbers').length, 1);

  // The app restarts after the payment activated the board but before it drew. Stripe's retry
  // draws it, and boards open in a browser hear about the change.
  await stop();
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite(join(dir, 'squares-db'));
  await db.query(`UPDATE pools SET drawn_at = NULL, row_digits = NULL, col_digits = NULL, draw_seed = NULL, status = 'open' WHERE id = 1`);
  await db.close();
  const restarted = await startApp(t, { dir, env });
  const stream = await fetch(`${restarted.base}/api/pools/${created.body.slug}/stream`);
  const reader = stream.body.getReader();
  let seen = '';
  const changed = (async () => {
    while (!seen.includes('event: change')) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += new TextDecoder().decode(value);
    }
  })();
  await wait(200);
  const retry = await restarted.request('/api/stripe/webhook', { method: 'POST', raw: payload, headers: { 'stripe-signature': `t=${ts},v1=${sig}` } });
  assert.equal(retry.status, 200);
  await Promise.race([changed, wait(5000)]);
  await reader.cancel();
  assert.match(seen, /event: change/, 'board viewers are told the board changed');
  const redrawn = (await restarted.request(admin, { cookie })).body;
  assert.equal(redrawn.pool.rowDigits.length, 10);
});

test('winner emails cut off by a restart go out once after it', { timeout: 90_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gotsquares-email-restart-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const requests = join(dir, 'requests.jsonl');
  const delivered = join(dir, 'delivered.jsonl');
  await writeFile(requests, '');
  await writeFile(delivered, '');

  // Stand-in for Resend that keeps idempotency keys across restarts like the real one: a key that
  // already sent an email gets 409 invalid_idempotent_request. With HANG_EMAILS set it never answers,
  // so the app is mid-send when it is killed. Mail to lost@ is cut off before Resend takes it; mail to
  // dup@ reaches Resend and is sent, but the app dies before it hears back.
  const fixture = join(dir, 'email-provider.mjs');
  await writeFile(fixture, `
    import { appendFileSync, readFileSync } from 'node:fs';
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      if (new URL(url).hostname !== 'api.resend.com') return fetchOriginal(url, options);
      const key = options.headers['Idempotency-Key'];
      const to = JSON.parse(options.body).to[0];
      appendFileSync(${JSON.stringify(requests)}, JSON.stringify({ key, to }) + '\\n');
      const hang = process.env.HANG_EMAILS === '1';
      if (hang && to.startsWith('lost@')) return new Promise(() => {});
      const seen = readFileSync(${JSON.stringify(delivered)}, 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l).key);
      if (key && seen.includes(key)) {
        return Promise.resolve(Response.json({ statusCode: 409, name: 'invalid_idempotent_request', message: 'Same key, already sent' }, { status: 409 }));
      }
      appendFileSync(${JSON.stringify(delivered)}, JSON.stringify({ key, to }) + '\\n');
      if (hang) return new Promise(() => {});
      return Promise.resolve(Response.json({ id: 'test' }));
    };
  `);
  const read = async (file) => (await readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const env = { STRIPE_SECRET_KEY: '', RESEND_API_KEY: 're_test_fixture', EMAIL_JOB_MS: '200', WINNER_EMAIL_DELAY_MS: '0', REMINDER_LEAD_MS: '0', EMAIL_STALE_MS: '1000' };
  const hanging = { ...env, HANG_EMAILS: '1' };

  let app = await startApp(t, { dir, imports: [fixture], env: hanging });
  const { cookie } = await app.post('/api/auth/signup', { email: 'owner@example.test', name: 'Arnold', password: 'restart-test-pass' });
  const boards = {};
  const winningBoard = async (contact) => {
    const r = await app.post('/api/admin/pools', { name: `Board for ${contact}`, league: 'nfl', home: { name: 'Detroit' }, away: { name: 'Chicago' }, autoDraw: true }, cookie);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const admin = `/api/admin/pools/${r.body.slug}`;
    assert.equal((await app.post(`${admin}/squares/bulk`, {
      assignments: Array.from({ length: 99 }, (_, idx) => ({ idx, name: `Player ${idx}` })),
    }, cookie)).status, 200);
    assert.equal((await app.post(`/api/pools/${r.body.slug}/claim`, { name: 'Winner', contact, indices: [99] })).status, 200);
    const { rowDigits, colDigits } = (await app.request(admin, { cookie })).body.pool;
    assert.equal((await app.request(`${admin}/scores/q1`, { method: 'PUT', body: { home: rowDigits[9], away: colDigits[9] }, cookie })).status, 200);
    boards[contact] = admin;
  };
  const triesTo = async (to) => (await read(requests)).filter((r) => r.to === to);

  // Run 1: the email to dup@ reaches Resend, then the app dies before it hears back.
  await winningBoard('dup@example.test');
  await until(async () => (await triesTo('dup@example.test')).length === 1, 'the first send to dup@', app.state);
  await app.stop();

  // Run 2: dup@ is retried with the same key and Resend refuses a second copy.
  // Then the email to lost@ is cut off before Resend takes it.
  app = await startApp(t, { dir, imports: [fixture], env: hanging });
  await until(async () => (await triesTo('dup@example.test')).length === 2, 'the retry to dup@', app.state);
  await winningBoard('lost@example.test');
  await until(async () => (await triesTo('lost@example.test')).length === 1, 'the first send to lost@', app.state);
  await app.stop();

  // Run 3: lost@ is retried with the same key and goes out.
  app = await startApp(t, { dir, imports: [fixture], env });
  await until(async () => (await triesTo('lost@example.test')).length === 2, 'the retry to lost@', app.state);
  await wait(1500);

  for (const to of ['dup@example.test', 'lost@example.test']) {
    const tries = await triesTo(to);
    assert.equal(tries.length, 2, `${to} is retried once, then left alone`);
    assert.ok(tries[0].key);
    assert.equal(tries[1].key, tries[0].key, 'a retry after a restart reuses the idempotency key');
    const audit = (await app.request(boards[to], { cookie })).body.audit;
    assert.equal(audit.filter((a) => a.action === 'winner_email').length, 1);
  }
  // Each winner got exactly one email.
  assert.deepEqual((await read(delivered)).map((d) => d.to).sort(), ['dup@example.test', 'lost@example.test']);
});
