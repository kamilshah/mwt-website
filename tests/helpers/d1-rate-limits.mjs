// A local stand-in for the rate-limit database (T-112): the real table over Node's built-in SQLite, in memory.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = 'integrations/cloudflare-d1/rate-limits/0001_request_counts.sql';
/** Synthetic, made at run time. */
export const RATE_KEY = 'k'.repeat(32);

/** `fail.match` makes every matching call throw. `calls` counts the statements that ran. */
export function rateLimitDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(SCHEMA, 'utf8'));
  const db = { sqlite, fail: { match: null }, calls: 0, rows: () => sqlite.prepare('SELECT * FROM request_counts').all() };
  const guarded = async (sql, work) => {
    if (db.fail.match?.test(sql)) throw new Error('simulated: database unavailable, with visitor text that must not leak');
    db.calls += 1;
    return work();
  };
  const statement = (sql, values = []) => ({
    bind: (...v) => statement(sql, v),
    first: () => guarded(sql, () => sqlite.prepare(sql).get(...values) ?? null),
    all: () => guarded(sql, () => ({ results: sqlite.prepare(sql).all(...values) })),
    run: () => guarded(sql, () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })),
  });
  db.prepare = (sql) => statement(sql);
  return db;
}
export const rateLimitEnv = (db = rateLimitDb()) => ({ RATE_LIMIT_DB: db, RATE_LIMIT_KEY: RATE_KEY });
