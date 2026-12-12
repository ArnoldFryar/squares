import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';

test('auto-draw boards draw at kickoff once a spot is claimed', { timeout: 20_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gotsquares-kickoff-'));
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;

  const app = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env, DATABASE_URL: '', DATA_DIR: dir, PORT: String(port), STRIPE_SECRET_KEY: '',
      BALLDONTLIE_API_KEY: '', KICKOFF_DRAW_MS: '200', EMAIL_JOB_MS: '600000',
      SESSION_SECRET: 'local-kickoff-test-session',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  app.stdout.on('data', (data) => { logs += data; });
  app.stderr.on('data', (data) => { logs += data; });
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

  const request = async (path, body, cookie) => {
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json(), cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
  };
  const { cookie } = await request('/api/auth/signup', { email: 'kickoff@example.test', password: 'isolated-test-pass' });
  const minutes = (n) => new Date(Date.now() + n * 60_000).toISOString();
  const board = async (name, gameTime, autoDraw, claim) => {
    const created = await request('/api/admin/pools', {
      name, league: 'nfl', home: { name: 'Detroit' }, away: { name: 'Tennessee' }, gameTime, autoDraw,
    }, cookie);
    assert.equal(created.status, 200, JSON.stringify(created.body));
    if (claim) assert.equal((await request(`/api/pools/${created.body.slug}/claim`, { name: 'Fan', indices: [42] })).status, 200);
    return created.body.slug;
  };

  const started = await board('Started with a claim', minutes(-1), true, true);
  const empty = await board('Started with no claims', minutes(-1), true, false);
  const manual = await board('Started without auto-draw', minutes(-1), false, true);
  const upcoming = await board('Not started yet', minutes(60), true, true);
  const stale = await board('Two days old', minutes(-48 * 60), true, true);

  const drawn = async (slug) => (await request(`/api/pools/${slug}`)).body.pool;
  for (let attempt = 0; attempt < 50 && !(await drawn(started)).drawnAt; attempt++) await wait(100);
  const pool = await drawn(started);
  assert.ok(pool.drawnAt, 'board that reached kickoff with a claim draws');
  assert.equal(pool.status, 'locked');
  assert.equal(pool.rowDigits.length, 10);
  await wait(500);
  for (const slug of [empty, manual, upcoming, stale]) assert.equal((await drawn(slug)).drawnAt, null, slug);
  // A drawn board stays closed to new claims.
  assert.equal((await request(`/api/pools/${started}/claim`, { name: 'Late fan', indices: [7] })).status, 400);
});
