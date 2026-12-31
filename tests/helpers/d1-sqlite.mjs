// A local stand-in for a Cloudflare D1 database: the same prepare/bind/first/all/run calls over Node's built-in
// SQLite, in memory, with the real table definition. No network and no Cloudflare account.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = 'integrations/cloudflare-d1/donation-store/0001_temporary_details.sql';

/** `fail.next` makes the next matching call throw: 'before' it runs, or 'after' it has taken effect. */
export function localD1(schema = SCHEMA) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(schema, 'utf8'));
  const fail = { next: null, match: /./ };
  const guarded = async (sql, work) => {
    const mode = fail.match.test(sql) ? fail.next : null;
    if (mode) fail.next = null;
    if (mode === 'before') throw new Error('simulated: database unavailable, with donor text that must not leak');
    const result = work();
    if (mode === 'after') throw new Error('simulated: answer lost, with donor text that must not leak');
    return result;
  };
  const statement = (sql, values = []) => ({
    bind: (...v) => statement(sql, v),
    first: () => guarded(sql, () => sqlite.prepare(sql).get(...values) ?? null),
    all: () => guarded(sql, () => ({ results: sqlite.prepare(sql).all(...values) })),
    run: () => guarded(sql, () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })),
  });
  return { prepare: (sql) => statement(sql), sqlite, fail, rows: () => sqlite.prepare('SELECT * FROM temporary_details').all() };
}
