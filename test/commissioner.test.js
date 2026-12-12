import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import { computeResults, digitsFromSeed } from '../server/logic.js';
import { verifyDraw } from '../web/verifyDraw.js';
import { parseGame } from '../server/scores.js';

const scoringPool = (format) => ({
  scoring_format: format,
  price_cents: 500,
  row_digits: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  col_digits: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  payouts: { q1: 20, q2: 20, q3: 20, ...(format === 'overtime' ? { q4: 20, final: 20 } : { final: 40 }) },
});
const squares = [{ idx: 77, player_name: 'Alex' }, { idx: 47, player_name: 'Sam' }];
const score = (period, home, away) => ({ period, home, away, source: 'live' });

test('legacy results keep their four periods', () => {
  const results = computeResults(scoringPool(), squares, [score('q4', 17, 17), score('final', 24, 17)]).results;
  assert.deepEqual(results.map((r) => r.period), ['q1', 'q2', 'q3', 'final']);
  assert.equal(results.at(-1).amount, 400);
  assert.equal(results.at(-1).winner.name, 'Sam');
});

test('optional overtime format has different winners, or rolls Q4 into final in regulation', () => {
  const pool = scoringPool('overtime');
  const overtime = computeResults(pool, squares, [score('q4', 17, 17), score('final', 24, 17)]).results;
  assert.equal(overtime[3].winner.name, 'Alex');
  assert.equal(overtime[4].winner.name, 'Sam');
  assert.equal(overtime[3].amount, 200);
  assert.equal(overtime[4].amount, 200);
  const regulation = computeResults(pool, squares, [score('q4', 24, 17), score('final', 24, 17)]).results;
  assert.equal(regulation[3].merged, true);
  assert.equal(regulation[3].winner, null);
  assert.equal(regulation[4].amount, 400);
  assert.equal(regulation[4].winner.name, 'Sam');
  const incomplete = computeResults(pool, squares, [score('final', 24, 17)]).results;
  assert.equal(incomplete[3].score, null);
  assert.equal(incomplete[4].amount, 200);
});

test('live scoring derives regulation from quarter totals for NFL and NBA', () => {
  const nfl = {
    id: 100, status: '4th Quarter', status_state: 'in_progress',
    home_team_q1: 7, home_team_q2: 3, home_team_q3: 0, home_team_q4: 7,
    visitor_team_q1: 0, visitor_team_q2: 7, visitor_team_q3: 3, visitor_team_q4: 7,
    home_team_score: 17, visitor_team_score: 17,
  };
  assert.equal(parseGame('nfl', nfl).scores.q4, undefined);
  assert.deepEqual(parseGame('nfl', { ...nfl, status: '2OT', home_team_score: 24 }).scores.q4, { home: 17, away: 17 });
  const nflFinal = parseGame('nfl', { ...nfl, status: 'Final', status_state: 'final', home_team_score: 24 });
  assert.deepEqual(nflFinal.scores.q4, { home: 17, away: 17 });
  assert.deepEqual(nflFinal.scores.final, { home: 24, away: 17 });

  const nba = {
    id: 200, status: '1st OT', period: 5, time: '2:00',
    home_q1: 30, home_q2: 22, home_q3: 25, home_q4: 23,
    visitor_q1: 18, visitor_q2: 27, visitor_q3: 25, visitor_q4: 30,
    home_team_score: 107, visitor_team_score: 105,
  };
  assert.equal(parseGame('nba', nba).state, 'in');
  assert.deepEqual(parseGame('nba', nba).scores.q4, { home: 100, away: 100 });
  assert.equal(parseGame('nba', nba).scores.final, undefined);
  const nbaFinal = parseGame('nba', { ...nba, status: 'Final', period: 4, home_team_score: 116, visitor_team_score: 114 });
  assert.deepEqual(nbaFinal.scores.q4, { home: 100, away: 100 });
  assert.deepEqual(nbaFinal.scores.final, { home: 116, away: 114 });
  assert.equal(parseGame('nba', { ...nba, home_q4: null }).scores.q4, undefined);
  // The period shows once when both the status and the clock carry it.
  assert.equal(parseGame('nba', { ...nba, status: '1st Qtr', period: 1, time: 'Q1 3:20' }).detail, 'Q1 3:20');
  assert.equal(parseGame('nba', nba).detail, '1st OT 2:00');
});

test('college basketball keeps halftime and final while college football supports regulation scoring', () => {
  const collegeBasketball = parseGame('ncaab', {
    id: 300, status_state: 'final', home_score_h1: 30, home_score_h2: 43,
    away_score_h1: 33, away_score_h2: 29, home_score: 73, away_score: 62,
  });
  assert.deepEqual(collegeBasketball.scores, { q2: { home: 30, away: 33 }, final: { home: 73, away: 62 } });
  const results = computeResults(
    { ...scoringPool('standard'), league: 'ncaab', payouts: { q2: 50, final: 50 } },
    squares, [score('q2', 30, 33), score('final', 73, 62)],
  ).results;
  assert.deepEqual(results.map(({ period, pct }) => [period, pct]), [['q2', 50], ['final', 50]]);
  const collegeFootball = parseGame('ncaaf', {
    id: 400, status_state: 'final', status: 'Final', period: 5,
    home_score_q1: 7, home_score_q2: 10, home_score_q3: 0, home_score_q4: 7,
    away_score_q1: 7, away_score_q2: 7, away_score_q3: 7, away_score_q4: 3,
    home_score: 30, away_score: 24,
  });
  assert.deepEqual(collegeFootball.scores.q4, { home: 24, away: 24 });
  assert.deepEqual(collegeFootball.scores.final, { home: 30, away: 24 });
});

test('demo seed reproduces the published sample number order', () => {
  const seed = 'd39ea9fd56ab4fb3d91b20c8408ab74fef7387e67b07a1822f5106336b3ea3401';
  assert.deepEqual(digitsFromSeed(seed, 'rows'), [4, 9, 1, 5, 7, 6, 2, 0, 8, 3]);
  assert.deepEqual(digitsFromSeed(seed, 'cols'), [8, 9, 1, 2, 5, 3, 6, 0, 7, 4]);
});

test('browser verification detects changed orders and seeds', async () => {
  const drawSeed = '0'.repeat(64);
  const draw = { drawSeed, rowDigits: digitsFromSeed(drawSeed, 'rows'), colDigits: digitsFromSeed(drawSeed, 'cols') };
  assert.equal(await verifyDraw(draw), true);
  assert.equal(await verifyDraw({ ...draw, rowDigits: draw.rowDigits.toReversed() }), false);
  assert.equal(await verifyDraw({ ...draw, colDigits: draw.colDigits.toReversed() }), false);
  assert.equal(await verifyDraw({ ...draw, drawSeed: '1'.repeat(64) }), false);
});

test('incomplete lines stay pending while reported zeroes count', () => {
  const game = {
    status_state: 'in_progress', status: 'Halftime', home_team_score: 10, visitor_team_score: 7,
    home_team_q1: 7, visitor_team_q1: 0, home_team_q2: null, visitor_team_q2: 7,
  };
  for (const bad of [null, undefined, '', ' ', -1, 'unknown', false]) {
    const ev = parseGame('nfl', { ...game, home_team_q2: bad });
    assert.deepEqual(ev.scores.q1, { home: 7, away: 0 });
    assert.equal(ev.scores.q2, undefined);
    assert.deepEqual(ev.pending, ['q2']);
    const pool = { ...scoringPool('standard'), game_state: ev };
    const half = computeResults(pool, squares, []).results[1];
    assert.equal(half.pending, true);
    assert.equal(half.winner, null);
    assert.equal(computeResults(pool, squares, [score('q2', 10, 7)]).results[1].winner.idx, 7);
  }
  assert.deepEqual(parseGame('nfl', { ...game, home_team_q2: 3 }).scores.q2, { home: 10, away: 7 });
  const final = parseGame('nfl', { ...game, status: 'Final', status_state: 'final', home_team_score: null });
  assert.equal(final.scores.final, undefined);
  assert.ok(final.pending.includes('final'));
  assert.equal(parseGame('ncaab', { status_state: 'final', away_score_h1: 20 }).scores.q2, undefined);
});

test('zero-percent periods keep their score without winners, including free games', () => {
  for (const price_cents of [0, 500]) {
    const pool = { ...scoringPool('standard'), price_cents, payouts: { q1: 0, q2: 0, q3: 0, final: 100 } };
    const { results } = computeResults(pool, squares, ['q1', 'q2', 'q3', 'final'].map((p) => score(p, 7, 7)));
    assert.ok(results.slice(0, 3).every((r) => r.score.home === 7 && r.winner === null));
    assert.equal(results.at(-1).winner.name, 'Alex');
  }
});

test('commissioner APIs keep bulk assignments atomic and reuse normal activation', { timeout: 20_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gotsquares-test-'));
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));

  const base = `http://127.0.0.1:${port}`;
  const fixture = join(dir, 'score-provider.mjs');
  await writeFile(fixture, `
    const fetchOriginal = globalThis.fetch;
    globalThis.fetch = (url, options) => {
      const request = new URL(url);
      if (request.hostname !== 'api.balldontlie.io') return fetchOriginal(url, options);
      if (request.pathname !== '/nfl/v1/games/5150') throw new Error('Unexpected request to score fixture');
      return Promise.resolve(Response.json({ data: {
        id: 5150, status: 'Final/OT', status_state: 'final',
        home_team_q1: 7, home_team_q2: 3, home_team_q3: 0, home_team_q4: 7,
        visitor_team_q1: 0, visitor_team_q2: 7, visitor_team_q3: 3, visitor_team_q4: 7,
        home_team_score: 24, visitor_team_score: 17,
      } }));
    };
  `);
  const app = spawn(process.execPath, ['--import', fixture, 'server/index.js'], {
    env: {
      ...process.env, DATABASE_URL: '', DATA_DIR: dir, PORT: String(port),
      BALLDONTLIE_API_KEY: 'local-score-fixture', BALLDONTLIE_RPM_NFL: '1000', POLL_MS: '60000',
      STRIPE_SECRET_KEY: 'sk_test_no_external_checkout',
      SESSION_SECRET: 'local-regression-test-session', OWNER_EMAIL: 'owner@example.test',
      FREE_BOARDS: '1', BOARD_PRICE_CENTS: '500',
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
    if (await fetch(`${base}/api/health`).then((response) => response.ok).catch(() => false)) break;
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
  const signup = (email) => post('/api/auth/signup', { email, password: 'isolated-test-pass' });

  const qr = await fetch(`${base}/api/demo/qr.svg`);
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type'), /image\/svg/);
  const commissioner = await signup('commissioner@example.test');
  const other = await signup('other@example.test');
  assert.equal(commissioner.status, 200);
  assert.equal(other.status, 200);
  const settings = {
    name: 'Original board', league: 'nba', home: { name: 'Detroit' }, away: { name: 'Chicago' },
    priceCents: 500, maxPerPlayer: 2, notes: 'Sample rules', scoringFormat: 'overtime',
  };
  const created = await post('/api/admin/pools', settings, commissioner.cookie);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.activated, true);
  const admin = `/api/admin/pools/${created.body.slug}`;
  const guest = `/api/pools/${created.body.slug}`;
  const bulk = (assignments, cookie = commissioner.cookie) => post(`${admin}/squares/bulk`, { assignments }, cookie);
  assert.equal((await request(admin, { cookie: other.cookie })).status, 404);
  assert.equal((await bulk([{ idx: 5, name: 'Stranger' }], other.cookie)).status, 404);
  assert.equal((await post(`${admin}/squares/bulk`, { assignments: [{ idx: 6, name: 'Anonymous' }] })).status, 401);
  assert.equal((await post(`${guest}/claim`, { name: 'Guest', contact: 'private@example.test', indices: [0] })).status, 200);
  assert.equal((await bulk([{ idx: 5, name: 'Alex' }, { idx: 0, name: 'Attempted overwrite' }])).status, 409);
  assert.deepEqual((await request(guest)).body.squares, [{ idx: 0, name: 'Guest' }]);
  assert.equal((await bulk([{ idx: 1, name: 'Guest' }, { idx: 2, name: ' guest ' }])).status, 400);
  assert.equal((await bulk([{ idx: 1, name: 'Alex' }, { idx: 1, name: 'Sam' }])).status, 400);
  assert.equal((await bulk([{ idx: 1, name: 'Alex' }, { idx: 2, name: 'Alex' }])).body.assigned, 2);

  const race = await Promise.all([
    bulk([{ idx: 3, name: 'Sam' }, { idx: 4, name: 'Sam' }]),
    post(`${guest}/claim`, { name: 'Second guest', indices: [3] }),
  ]);
  assert.deepEqual(race.map(({ status }) => status).sort(), [200, 409]);
  const guestBoard = (await request(guest)).body;
  assert.equal(guestBoard.squares.some(({ idx }) => idx === 4), race[0].status === 200);
  assert.equal(guestBoard.squares.some((sq) => 'contact' in sq || 'paid' in sq), false);
  assert.equal((await post(`${admin}/draw`, {}, commissioner.cookie)).status, 200);
  assert.equal((await bulk([{ idx: 22, name: 'Late guest' }])).status, 409);
  const updateScore = (period, home, away) =>
    request(`${admin}/scores/${period}`, { method: 'PUT', body: { home, away }, cookie: commissioner.cookie });
  assert.equal((await updateScore('q4', 100, 100)).status, 200);
  assert.equal((await updateScore('final', 111, 106)).status, 200);
  assert.deepEqual((await request(guest)).body.summary.results.slice(-2).map(({ pct }) => pct), [20, 20]);

  const original = (await request(admin, { cookie: commissioner.cookie })).body;
  assert.equal(original.pool.scoringFormat, 'overtime');
  assert.equal(original.audit.some((entry) => entry.action === 'assign_bulk'), true);
  const rematch = await post('/api/admin/pools', {
    name: 'Rematch', home: { name: 'Boston' }, away: { name: 'Detroit' },
    league: original.pool.league, scoringFormat: original.pool.scoringFormat, payouts: original.pool.payouts,
    priceCents: original.pool.priceCents, maxPerPlayer: original.pool.maxPerPlayer, notes: original.pool.notes,
  }, commissioner.cookie);
  assert.equal(rematch.status, 200);
  assert.equal(rematch.body.activated, false);
  const fresh = (await request(`/api/admin/pools/${rematch.body.slug}`, { cookie: commissioner.cookie })).body;
  assert.deepEqual(fresh.squares, []);
  assert.equal(fresh.pool.rowDigits, null);
  assert.equal(fresh.pool.drawSeed, null);
  assert.equal(fresh.pool.game, null);
  assert.equal(fresh.pool.notes, settings.notes);
  assert.equal(fresh.summary.results.every(({ score }) => score === null), true);
  assert.equal((await post(`/api/pools/${rematch.body.slug}/claim`, { name: 'Guest', indices: [0] })).status, 400);
  const college = await post('/api/admin/pools', { ...settings, league: 'ncaab', scoringFormat: undefined }, other.cookie);
  assert.equal(college.status, 200);
  const collegeBoard = (await request(`/api/pools/${college.body.slug}`)).body;
  assert.deepEqual(collegeBoard.pool.periods, ['q2', 'final']);
  assert.deepEqual(collegeBoard.pool.payouts, { q2: 50, final: 50 });
  assert.equal((await post('/api/admin/pools', { ...settings, league: 'ncaab' }, other.cookie)).status, 400);
  const legacy = await post('/api/admin/pools', { ...settings, scoringFormat: undefined }, other.cookie);
  assert.equal(legacy.status, 200);
  assert.equal((await request(`/api/admin/pools/${legacy.body.slug}/scores/q4`, {
    method: 'PUT', body: { home: 20, away: 20 }, cookie: other.cookie,
  })).status, 400);

  const owner = await signup('owner@example.test');
  await t.test('distinct guests need distinct names and payments stay independent', async () => {
    const { cookie } = owner;
    const { body: board } = await post('/api/admin/pools', settings, cookie);
    const route = `/api/admin/pools/${board.slug}`;
    const claim = (idx, name, contact, previousToken) =>
      post(`/api/pools/${board.slug}/claim`, { name, contact, indices: [idx], previousToken });
    const first = await claim(1, 'Alex', 'one@example.test');
    const token = first.body.claims[0].token;
    assert.equal((await claim(2, ' ALEX ', 'two@example.test')).status, 400);
    assert.equal((await claim(2, 'Alex', 'one@example.test')).status, 400);
    assert.equal((await claim(2, 'Alex', 'two@example.test', token)).status, 400);
    assert.equal((await claim(2, 'Alex B', 'two@example.test')).status, 200);
    assert.equal((await claim(3, 'Alex', 'one@example.test', token)).status, 200);
    assert.equal((await post(`${route}/players/paid`, { key: 'alex', contact: 'one@example.test', paid: true }, cookie)).body.updated, 2);
    const data = (await request(route, { cookie })).body;
    assert.deepEqual(data.squares.map((sq) => sq.paid), [true, false, true]);
    assert.equal(data.summary.collected, 1000);
    assert.equal(data.players.length, 2);
    const concurrent = await Promise.all([claim(4, 'Pat', ''), claim(5, 'pat', '')]);
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 400]);
  });

  await t.test('pause is reversible, draw freezes terms and ownership, score history survives clearing', async () => {
    const { cookie } = owner;
    const { body: board } = await post('/api/admin/pools', settings, cookie);
    const route = `/api/admin/pools/${board.slug}`;
    const player = `/api/pools/${board.slug}`;
    const send = (path, method, body) => request(route + path, { method, body, cookie });
    const get = async () => (await request(route, { cookie })).body;
    const first = await post(player + '/claim', { name: 'Taylor', indices: [25] });
    assert.equal((await send('/status', 'POST', { status: 'locked' })).status, 200);
    assert.equal((await get()).pool.drawSeed, null);
    assert.equal((await post(player + '/claim', { name: 'Sam', indices: [41] })).status, 400);
    assert.equal((await send('/status', 'POST', { status: 'open' })).status, 200);
    assert.equal((await send('/draw', 'POST', {})).status, 200);
    assert.equal((await send('/reset-draw', 'POST', {})).status, 409);
    assert.equal((await send('/reset-draw', 'POST', { confirm: (await get()).pool.drawSeed })).status, 200);
    assert.equal((await send('/draw', 'POST', {})).status, 200);
    const { pool } = await get();
    assert.equal((await post(player + '/release', { idx: 25, token: first.body.claims[0].token })).status, 403);
    assert.equal((await send('/squares/41', 'PUT', { name: 'Late entry' })).status, 409);
    assert.equal((await send('/scores/final', 'PUT', { home: pool.rowDigits[2], away: pool.colDigits[5] })).status, 200);
    assert.equal((await send('/status', 'POST', { status: 'final' })).status, 200);
    assert.equal((await send('/squares/25', 'PUT', { name: 'Casey' })).status, 409);
    assert.equal((await send('/squares/25', 'DELETE')).status, 409);
    assert.equal((await send('', 'PATCH', { priceCents: 5000 })).status, 409);
    assert.equal((await send('', 'PATCH', { payouts: { final: 100 } })).status, 409);
    assert.equal((await send('', 'PATCH', { notes: 'Thanks!' })).status, 200);
    assert.equal((await send('/squares/25', 'PATCH', { paid: true })).status, 200);
    const current = await get();
    assert.equal(current.summary.collected, 500);
    const result = current.summary.results.at(-1);
    assert.equal(result.winner.name, 'Taylor');
    assert.equal((await send('/scores/final', 'DELETE', {})).status, 409);
    assert.equal((await send('/scores/final', 'DELETE', { previous: result.score })).status, 200);
    assert.equal((await send('/status', 'POST', { status: 'locked' })).status, 200);
    assert.equal((await send('/reset-draw', 'POST', { confirm: pool.drawSeed })).status, 409);
    assert.equal((await get()).pool.canResetDraw, false);
  });

  const liveBoard = async (format) => {
    const match = await post('/api/admin/pools', { ...settings, league: 'nfl', scoringFormat: format, espnEventId: '5150' }, owner.cookie);
    assert.equal(match.status, 200);
    const route = `/api/admin/pools/${match.body.slug}`;
    const load = () => request(route, { cookie: owner.cookie });
    assert.equal((await post(`${route}/draw`, {}, owner.cookie)).status, 200);
    assert.equal((await post(`${route}/sync`, {}, owner.cookie)).status, 200);
    return { route, load };
  };
  const liveStandard = await liveBoard('standard');
  assert.deepEqual((await liveStandard.load()).body.summary.results.map((r) => r.period), ['q1', 'q2', 'q3', 'final']);
  const liveOvertime = await liveBoard('overtime');
  let entries = (await liveOvertime.load()).body.summary.results;
  assert.deepEqual(entries[3].score, { home: 17, away: 17, source: 'live' });
  assert.deepEqual(entries[4].score, { home: 24, away: 17, source: 'live' });
  const correct = (previous) => request(`${liveOvertime.route}/scores/final`, {
    method: 'PUT', body: { home: 25, away: 17, previous }, cookie: owner.cookie,
  });
  assert.equal((await correct()).status, 409);
  assert.equal((await correct(entries[4].score)).status, 200);
  assert.equal((await correct(entries[4].score)).status, 409);
  assert.deepEqual((await liveOvertime.load()).body.audit.find((e) => e.action === 'score_manual').detail.previous, entries[4].score);
  assert.equal((await post(`${liveOvertime.route}/sync`, {}, owner.cookie)).status, 200);
  entries = (await liveOvertime.load()).body.summary.results;
  assert.deepEqual(entries[4].score, { home: 25, away: 17, source: 'manual' });
});

test('password reset links are signed, expire and tie to the password version', async () => {
  const { makeResetToken, readResetToken } = await import('../server/auth.js');
  const now = Date.now();
  const token = makeResetToken({ id: 7, pw_version: 3 }, now);
  assert.deepEqual(
    (({ uid, v }) => ({ uid, v }))(readResetToken(token, now + 1000)),
    { uid: 7, v: 3 },
  );
  assert.equal(readResetToken(token, now + 61 * 60 * 1000), null);
  assert.equal(readResetToken(token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), now), null);
  assert.equal(readResetToken('garbage', now), null);
});
