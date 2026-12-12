// Database layer. Uses Postgres when DATABASE_URL is set (Railway),
// otherwise an embedded PGlite database on disk (local / Raspberry Pi).
import fs from 'node:fs';
import path from 'node:path';

let impl;

export async function initDb() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import('pg');
    const ssl = /sslmode=require/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined;
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 10 });
    impl = {
      kind: 'postgres',
      query: (sql, params) => pool.query(sql, params),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn({ query: (s, p) => client.query(s, p) });
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = process.env.DATA_DIR || path.resolve('data');
    fs.mkdirSync(dir, { recursive: true });
    const db = new PGlite(path.join(dir, 'squares-db'));
    await db.waitReady;
    impl = {
      kind: 'pglite',
      query: (sql, params) => db.query(sql, params),
      tx: (fn) => db.transaction((t) => fn({ query: (s, p) => t.query(s, p) })),
    };
  }
  await migrate();
  return impl.kind;
}

export const query = (sql, params = []) => impl.query(sql, params);
export const tx = (fn) => impl.tx(fn);

async function migrate() {
  const stmts = [
    `CREATE TABLE IF NOT EXISTS pools (
      id SERIAL PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      league TEXT NOT NULL DEFAULT 'nfl',
      espn_event_id TEXT,
      game_time TIMESTAMPTZ,
      home_team TEXT NOT NULL,
      home_abbr TEXT NOT NULL,
      home_color TEXT,
      away_team TEXT NOT NULL,
      away_abbr TEXT NOT NULL,
      away_color TEXT,
      price_cents INTEGER NOT NULL DEFAULT 0,
      max_per_player INTEGER NOT NULL DEFAULT 0,
      payouts JSONB NOT NULL DEFAULT '{"q1":20,"q2":20,"q3":20,"final":40}',
      status TEXT NOT NULL DEFAULT 'open',
      row_digits JSONB,
      col_digits JSONB,
      draw_seed TEXT,
      drawn_at TIMESTAMPTZ,
      notes TEXT NOT NULL DEFAULT '',
      payment_info TEXT NOT NULL DEFAULT '',
      game_state JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS squares (
      pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      idx SMALLINT NOT NULL,
      player_name TEXT NOT NULL,
      player_key TEXT NOT NULL,
      contact TEXT NOT NULL DEFAULT '',
      claim_token TEXT,
      paid BOOLEAN NOT NULL DEFAULT false,
      claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (pool_id, idx)
    )`,
    `CREATE TABLE IF NOT EXISTS scores (
      pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      period TEXT NOT NULL,
      home INTEGER NOT NULL,
      away INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (pool_id, period)
    )`,
    `CREATE TABLE IF NOT EXISTS audit (
      id SERIAL PRIMARY KEY,
      pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      at TIMESTAMPTZ NOT NULL DEFAULT now(),
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      detail JSONB
    )`,
    `CREATE INDEX IF NOT EXISTS audit_pool_idx ON audit(pool_id, at DESC)`,
    `CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      pw_version INTEGER NOT NULL DEFAULT 1,
      is_owner BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      last_login_at TIMESTAMPTZ
    )`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS activated BOOLEAN NOT NULL DEFAULT true`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS activation TEXT NOT NULL DEFAULT 'legacy'`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS scoring_format TEXT NOT NULL DEFAULT 'standard'`,
    `CREATE INDEX IF NOT EXISTS pools_owner_idx ON pools(owner_id)`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS free_used INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_source JSONB`,
    `CREATE TABLE IF NOT EXISTS payments (
      id SERIAL PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      pool_id INTEGER REFERENCES pools(id) ON DELETE SET NULL,
      stripe_session_id TEXT UNIQUE NOT NULL,
      amount_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      paid_at TIMESTAMPTZ
    )`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS auto_draw BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS email_winners BOOLEAN NOT NULL DEFAULT true`,
    `CREATE TABLE IF NOT EXISTS email_log (
      pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      ref TEXT NOT NULL,
      recipient TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'sending',
      attempts INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sent_at TIMESTAMPTZ,
      PRIMARY KEY (pool_id, kind, ref)
    )`,
    // When the current send was reserved, so a reservation left behind by a restart can be picked up again.
    `ALTER TABLE email_log ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ`,
    // Players opt in to commissioner update emails when they claim.
    `ALTER TABLE squares ADD COLUMN IF NOT EXISTS updates_ok BOOLEAN NOT NULL DEFAULT false`,
    `CREATE TABLE IF NOT EXISTS announcements (
      id SERIAL PRIMARY KEY,
      pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      emailed INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      cleared_at TIMESTAMPTZ
    )`,
    `CREATE INDEX IF NOT EXISTS announcements_pool_idx ON announcements(pool_id, created_at DESC)`,
    // True while an emailed announcement still has players to send to, so a restart can resume it.
    `ALTER TABLE announcements ADD COLUMN IF NOT EXISTS email_pending BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS game_type TEXT NOT NULL DEFAULT 'squares'`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}'`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS home_id INTEGER`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS away_id INTEGER`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS slot_map JSONB`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS party_slug TEXT`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS config_locked BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS award TEXT`,
    `ALTER TABLE pools ADD COLUMN IF NOT EXISTS result_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS party_idx ON pools(party_slug) WHERE party_slug IS NOT NULL`,
    `CREATE TABLE IF NOT EXISTS prop_questions (
      pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      idx SMALLINT NOT NULL, prompt TEXT NOT NULL, kind TEXT NOT NULL,
      options JSONB NOT NULL, line REAL, points SMALLINT NOT NULL,
      answer SMALLINT, voided BOOLEAN NOT NULL DEFAULT false, graded_at TIMESTAMPTZ,
      PRIMARY KEY(pool_id, idx)
    )`,
    `CREATE TABLE IF NOT EXISTS prop_entries (
      id SERIAL PRIMARY KEY, pool_id INTEGER NOT NULL REFERENCES pools(id) ON DELETE CASCADE,
      player_key TEXT NOT NULL, player_name TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '',
      updates_ok BOOLEAN NOT NULL DEFAULT false, claim_token TEXT NOT NULL, tiebreaker INTEGER NOT NULL,
      paid BOOLEAN NOT NULL DEFAULT false, claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(pool_id, player_key)
    )`,
    `CREATE TABLE IF NOT EXISTS prop_picks (
      entry_id INTEGER NOT NULL REFERENCES prop_entries(id) ON DELETE CASCADE,
      question_idx SMALLINT NOT NULL, pick SMALLINT NOT NULL, PRIMARY KEY(entry_id, question_idx)
    )`,
  ];
  for (const s of stmts) await impl.query(s, []);
}
