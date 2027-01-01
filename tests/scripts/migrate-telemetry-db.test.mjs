// T-124: the script that updates the trial telemetry database on deploy, against a local SQLite database behind a fake
// Cloudflare API. No network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { FOLDER, checked, migrate, readMigrations } from '../../scripts/migrate-telemetry-db.mjs';

const FILES = ['0001_site_events.sql', '0002_device.sql'];
const text = (name) => readFileSync(`${FOLDER}/${name}`, 'utf8');

function cloudflare({ connected = true, refuse } = {}) {
  const db = new DatabaseSync(':memory:');
  const calls = [];
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
  const fetchImpl = async (url, { headers, body }) => {
    const path = url.split('/accounts/acc/')[1];
    calls.push([path, headers.Authorization]);
    if (path === 'pages/projects/trial') return reply(200, { success: true, result: { deployment_configs: { production: { d1_databases: { DONATION_DB: { id: 'donors' }, ...(connected && { TELEMETRY_DB: { id: 'telemetry' } }) } } } } });
    assert.equal(path, 'd1/database/telemetry/query', 'no other database is ever touched');
    const { sql } = JSON.parse(body);
    if (refuse?.test(sql)) return reply(403, { success: false, errors: [{ code: 10000, message: 'secret detail' }] });
    try {
      if (/^SELECT/.test(sql)) return reply(200, { success: true, result: [{ success: true, results: db.prepare(sql).all() }] });
      db.exec(`BEGIN; ${sql}; COMMIT`);
      return reply(200, { success: true, result: [{ success: true, results: [] }] });
    } catch {
      if (db.isTransaction) db.exec('ROLLBACK');
      return reply(400, { success: false, errors: [{ code: 7500, message: 'secret detail' }] });
    }
  };
  const logs = [];
  const run = (over = {}) => migrate({ accountId: 'acc', pagesToken: 'pages-token', d1Token: 'd1-token', project: 'trial', fetchImpl, log: (l) => logs.push(l), ...over });
  return { db, calls, logs, run, names: () => db.prepare('SELECT name FROM d1_migrations ORDER BY id').all().map((r) => r.name), columns: () => db.prepare("SELECT name FROM pragma_table_info('site_events')").all().map((r) => r.name) };
}

describe('updating the trial telemetry database (T-124)', () => {
  it('sets up an empty database, and changes nothing the second time', async () => {
    const cf = cloudflare();
    assert.deepEqual(await cf.run(), { applied: FILES, noted: [] });
    assert.ok(cf.columns().includes('device'));
    assert.deepEqual(await cf.run(), { applied: [], noted: [] });
    assert.deepEqual(cf.names(), FILES);
  });

  it('copes with a database set up by hand, with or without the device column, and keeps its rows', async () => {
    for (const byHand of [false, true]) {
      const cf = cloudflare();
      cf.db.exec(text(FILES[0]));
      cf.db.exec('ALTER TABLE site_events ADD COLUMN place TEXT'); // left over from the first draft of the table
      cf.db.exec("INSERT INTO site_events (at, source, area, event, problem) VALUES (1, 'server', 'order', 'order created', 0)");
      if (byHand) cf.db.exec(text(FILES[1]));
      assert.deepEqual(await cf.run(), byHand ? { applied: [], noted: FILES } : { applied: [FILES[1]], noted: [FILES[0]] });
      assert.equal(cf.columns().filter((c) => c === 'device').length, 1);
      assert.equal(cf.db.prepare('SELECT COUNT(*) AS n FROM site_events').get().n, 1);
      assert.deepEqual(cf.names(), FILES);
    }
  });

  it('runs a later file once, and stops at one that fails without noting it', async () => {
    const cf = cloudflare();
    const later = { name: '0003_more.sql', sql: 'ALTER TABLE site_events ADD COLUMN more TEXT' };
    await cf.run();
    await assert.rejects(cf.run({ migrations: [...readMigrations(), { name: '0003_bad.sql', sql: 'ALTER TABLE missing ADD COLUMN more TEXT' }, { ...later, name: '0004_more.sql' }] }), /^Error: Running 0003_bad\.sql failed \(HTTP 400, Cloudflare code 7500\)\.$/);
    assert.deepEqual(cf.names(), FILES);
    assert.deepEqual((await cf.run({ migrations: [...readMigrations(), later] })).applied, ['0003_more.sql']);
  });

  it('uses each token only for its own job, and shows neither', async () => {
    const cf = cloudflare();
    await cf.run();
    for (const [path, auth] of cf.calls) assert.equal(auth, path.startsWith('pages/') ? 'Bearer pages-token' : 'Bearer d1-token');
    const refused = cloudflare({ refuse: /d1_migrations/ });
    await assert.rejects(refused.run(), (e) => /HTTP 403, Cloudflare code 10000/.test(e.message) && !/token|secret/.test(e.message));
    assert.doesNotMatch(cf.logs.join(), /token|telemetry\b.*id/);
    await assert.rejects(cf.run({ d1Token: '' }), /required/);
  });

  it('does nothing when no telemetry database is connected', async () => {
    const cf = cloudflare({ connected: false });
    assert.deepEqual(await cf.run(), { applied: [], noted: [] });
    assert.equal(cf.calls.length, 1);
  });

  it('refuses a file that could change or remove anything', () => {
    for (const sql of ['DROP TABLE site_events', 'DELETE FROM site_events', 'UPDATE site_events SET page = NULL', 'ALTER TABLE site_events DROP COLUMN page', 'ALTER TABLE site_events RENAME TO x', 'CREATE INDEX a ON b (c); DROP INDEX a', '-- nothing']) assert.throws(() => checked('0003_x.sql', sql), sql);
    assert.throws(() => checked("0003_x'.sql", 'CREATE TABLE a (b TEXT)'), /name it/);
    assert.deepEqual(readMigrations().map((m) => m.name), FILES, 'the real files pass');
  });

  it('runs in Deploy Trial Site before the deploy, with its own token, and says when that token is missing', () => {
    const yaml = readFileSync('.github/workflows/deploy-test.yml', 'utf8');
    const step = yaml.split('- name: Update the telemetry database')[1].split('\n      - name:')[0];
    assert.ok(yaml.indexOf('- name: Update the telemetry database') < yaml.indexOf('"$wrangler" pages deploy'));
    assert.match(step, /D1_TOKEN: \$\{\{ secrets\.CLOUDFLARE_TRIAL_D1_TOKEN \}\}/);
    assert.match(step, /::warning::/);
    assert.doesNotMatch(step, /continue-on-error|\|\| true/);
    assert.doesNotMatch(yaml.split('- name: Deploy to Cloudflare Pages (trial)')[1], /D1_TOKEN/, 'the deploy itself never gets it');
  });
});
