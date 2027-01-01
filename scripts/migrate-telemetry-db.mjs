#!/usr/bin/env node
// T-124: brings the trial site's telemetry database up to date before a new version of the site goes live
// (docs/TELEMETRY.md). Deploy Trial Site runs it. It runs the files in integrations/cloudflare-d1/telemetry/ that the
// database hasn't had, in order, and notes each one in the table d1_migrations, as Wrangler's own migrations do.
// - The database is the one connected to the trial project as TELEMETRY_DB, looked up in its settings. So it can't be
//   the donor details database by a mistyped name.
// - A file may only add (a table, an index or a column), because the version of the site already running keeps using the
//   database until the new one is live. Any other statement stops the run before anything is sent.
// - The first two files were run by hand on the first database. They are recognised by what they made, and only noted.
//
// Usage: node scripts/migrate-telemetry-db.mjs --project mwt-website-test
// Env:   CLOUDFLARE_ACCOUNT_ID, PAGES_TOKEN (Pages: reads the project's settings), D1_TOKEN (D1: Edit)
// Logs file names only: never a token, an ID or a row.

import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://api.cloudflare.com/client/v4';
export const FOLDER = 'integrations/cloudflare-d1/telemetry';
const FILE_RE = /^\d{4}_[a-z0-9_]+\.sql$/;
const ADDS_ONLY = /^(CREATE TABLE|CREATE INDEX|ALTER TABLE \w+ ADD COLUMN)\b/i;
const LEDGER = `CREATE TABLE IF NOT EXISTS d1_migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`;
/** Finds a row if the file's change is already there. Only for files that were run by hand before this script existed. */
const MADE_BY_HAND = {
  '0001_site_events.sql': "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'site_events'",
  '0002_device.sql': "SELECT 1 FROM pragma_table_info('site_events') WHERE name = 'device'",
};

/** The files in order, checked. */
export function readMigrations(folder = FOLDER) {
  return readdirSync(folder).filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: checked(name, readFileSync(`${folder}/${name}`, 'utf8')) }));
}

/** The file's statements without comments, or an error if one could change or remove something. */
export function checked(name, text) {
  if (!FILE_RE.test(name)) throw new Error(`${name}: name it like 0003_what_it_adds.sql.`);
  const statements = text.replace(/--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
  if (statements.length === 0) throw new Error(`${name}: it has no statement.`);
  for (const s of statements) if (!ADDS_ONLY.test(s.replace(/\s+/g, ' '))) throw new Error(`${name}: only new tables, indexes and columns are allowed.`);
  return statements.join(';\n');
}

export async function migrate({ accountId, pagesToken, d1Token, project, migrations = readMigrations(), fetchImpl = fetch, log = console.log }) {
  if (!accountId || !pagesToken || !d1Token || !project) throw new Error('CLOUDFLARE_ACCOUNT_ID, PAGES_TOKEN, D1_TOKEN and --project are required.');
  const call = async (what, path, token, body) => {
    const res = await fetchImpl(`${API}/accounts/${accountId}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(30_000),
    });
    const reply = await res.json().catch(() => null);
    if (!res.ok || reply?.success !== true) throw new Error(`${what} failed (HTTP ${res.status}, Cloudflare code ${Number(reply?.errors?.[0]?.code) || 'none'}).`);
    return reply.result;
  };

  const { deployment_configs: configs } = await call('Reading the trial project’s settings', `pages/projects/${encodeURIComponent(project)}`, pagesToken);
  const database = configs?.production?.d1_databases?.TELEMETRY_DB?.id;
  if (!database) {
    log('No telemetry database is connected to the trial project, so there is nothing to update.');
    return { applied: [], noted: [] };
  }
  const query = async (what, sql) => {
    const results = await call(what, `d1/database/${encodeURIComponent(database)}/query`, d1Token, { sql });
    if (!Array.isArray(results) || results.some((r) => r.success !== true)) throw new Error(`${what} failed.`);
    return results.at(-1)?.results ?? [];
  };

  await query('Preparing the list of changes', LEDGER);
  const had = new Set((await query('Reading the list of changes', 'SELECT name FROM d1_migrations')).map((r) => r.name));
  const done = { applied: [], noted: [] };
  for (const { name, sql } of migrations.filter((m) => !had.has(m.name))) {
    const note = `INSERT INTO d1_migrations (name) VALUES ('${name}')`;
    if (MADE_BY_HAND[name] && (await query(`Checking ${name}`, MADE_BY_HAND[name])).length > 0) {
      await query(`Noting ${name}`, note);
      done.noted.push(name);
      log(`${name}: already there, noted.`);
    } else {
      // In one request, so that a change isn't made without being noted.
      await query(`Running ${name}`, `${sql};\n${note}`);
      done.applied.push(name);
      log(`${name}: done.`);
    }
  }
  if (done.applied.length + done.noted.length === 0) log('The telemetry database is up to date.');
  return done;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = process.argv.indexOf('--project');
  const { CLOUDFLARE_ACCOUNT_ID: accountId, PAGES_TOKEN: pagesToken, D1_TOKEN: d1Token } = process.env;
  migrate({ accountId, pagesToken, d1Token, project: at > 0 ? process.argv[at + 1] : '' }).catch((error) => {
    console.error(`::error::${error.message} The trial site wasn't updated. See docs/TELEMETRY.md, "Changing the database".`);
    process.exitCode = 1;
  });
}
