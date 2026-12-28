// T-100 (#192, REQ-PAY-001): which mailbox gets which alert, once, and never again after a restart. The history runs
// on a local SQLite database with the real tables. Synthetic references only; addresses are assembled at runtime.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { ALERT_ROUTES, MAX_CLAIMS_PER_RUN, MAX_MAILBOXES, alertMailboxes, mailboxKey, sendAlerts } from '../../lib/donation/alertRouting.ts';
import { DEFAULT_ALERT_POLICY } from '../../lib/donation/alerts.ts';
import { appsScriptAlertBackup } from '../../lib/donation/appsScriptLedger.ts';
import { d1AlertHistory } from '../../lib/donation/d1AlertHistory.ts';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { processDue } from '../../lib/donation/processor.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { LEDGER_ENV, loadDonationsScript } from '../helpers/donations-apps-script.mjs';

const MIN = 60_000;
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 28, 12);
const box = (name) => [name, 'example.org'].join('@');
const [ACCOUNTS, GIFT_AID, INFO] = ['accounts', 'giftaid', 'enquiries'].map(box);
const ENV = { DONATION_ALERT_TO: `${ACCOUNTS}, ${GIFT_AID}`, DONATION_INTEGRATION_ALERT_TO: INFO };
const listOf = (n, name = 'box') => Array.from({ length: n }, (_, i) => box(`${name}${i}`)).join(', ');
const ref = (n) => `DW-${n.toString(16).padStart(16, '0')}`;

/** Cloudflare D1's calls over Node's built-in SQLite. `down.on` makes every call fail. */
function localDb() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('integrations/cloudflare-d1/donation-alerts/0001_alert_history.sql', 'utf8'));
  const down = { on: false };
  const statement = (sql, values = []) => ({
    bind: (...v) => statement(sql, v),
    all: async () => {
      if (down.on) throw new Error('simulated database text');
      return { results: sqlite.prepare(sql).all(...values) };
    },
    run: async () => sqlite.prepare(sql).run(...values),
  });
  return { prepare: (sql) => statement(sql), sqlite, down };
}

/** A captured donation whose recording (or, once recorded, receipt) has failed `times` times. */
function failing(n, stage = 'recording', times = 3, failure = 'unavailable') {
  let item = newWorkItem({ workRef: ref(n), amountPence: 1234, payloadRef: 'P-1', now: T0 });
  const on = (e) => (item = applyEvent(item, e, T0));
  on({ type: 'order-created', orderId: 'SYNTH0ORDER01' });
  on({ type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 1234, currency: 'GBP' });
  if (stage === 'receipt') {
    on({ type: 'stage-started', stage: 'recording' });
    on({ type: 'stage-done', stage: 'recording', ref: ref(n) });
  }
  for (let i = 0; i < times; i++) {
    on({ type: 'stage-started', stage });
    on({ type: 'stage-failed', stage, failure });
  }
  return item;
}

function world({ env = ENV } = {}) {
  const db = localDb();
  const mail = [];
  const logs = [];
  // The backup is the real donations script. Its clock follows each run's `now`.
  const script = loadDonationsScript({ clock: { now: T0 } });
  const outcome = { of: () => ({ status: 'sent', id: 'm' }) };
  return {
    db,
    mail,
    logs,
    outcome,
    script,
    to: () => mail.map((m) => m.to),
    run: (over = {}) => {
      script.clock.now = over.now ?? T0;
      return sendAlerts({
        items: [],
        problems: [],
        history: d1AlertHistory(db), // a new one each run, as after a restart
        sender: {
          send: async (m) => {
            const r = outcome.of(m);
            mail.push(m);
            return r;
          },
        },
        env,
        label: 'Example Charity',
        replyTo: INFO,
        now: T0,
        backup: appsScriptAlertBackup(LEDGER_ENV, script.fetch, { now: () => script.clock.now }), // new each run: nothing is remembered here
        log: (l) => logs.push(l),
        ...over,
      });
    },
  };
}

describe('who gets which alert (T-100, #192)', () => {
  it('the mapping is one table with one category for each step and part', () => {
    assert.deepEqual(ALERT_ROUTES, {
      recording: 'donation',
      receipt: 'donation',
      paypal: 'integration',
      ledger: 'integration',
      'details-store': 'integration',
      'mail-sender': 'integration',
    });
  });

  it('the table decides where every alert goes: changing an entry changes the mailbox', async () => {
    const problems = ['paypal', 'ledger', 'details-store', 'mail-sender'].map((part) => ({ part, failure: 'timeout' }));
    const policy = { ...DEFAULT_ALERT_POLICY, threshold: 1 };
    for (const step of Object.keys(ALERT_ROUTES)) {
      const work = step === 'recording' || step === 'receipt' ? { items: [failing(1, step)] } : { problems: problems.filter((p) => p.part === step) };
      for (const category of ['donation', 'integration']) {
        const w = world();
        await w.run({ ...work, policy, routes: { ...ALERT_ROUTES, [step]: category } });
        assert.deepEqual(w.to(), category === 'donation' ? [ACCOUNTS, GIFT_AID] : [INFO], `${step} to ${category}`);
      }
    }
  });

  it('a failing recording or receipt goes to every donation mailbox and nobody else', async () => {
    for (const stage of ['recording', 'receipt']) {
      const w = world();
      assert.deepEqual(await w.run({ items: [failing(1, stage)] }), { sent: 2, failed: 0, uncertain: 0 });
      assert.deepEqual(w.to(), [ACCOUNTS, GIFT_AID]);
      assert.ok(w.mail[0].text.includes(`${ref(1)} | ${stage} | unavailable | attempts 3`));
      assert.match(w.mail[0].subject, /^Example Charity: /);
    }
  });

  it('a failing part goes to the integration mailbox after the third run in a row, and success starts the count again', async () => {
    const w = world();
    const problems = [{ part: 'paypal', failure: 'timeout' }];
    await w.run({ problems });
    await w.run({ problems, now: T0 + MIN });
    await w.run({ now: T0 + 2 * MIN });
    await w.run({ problems, now: T0 + 3 * MIN });
    await w.run({ problems, now: T0 + 4 * MIN });
    assert.equal(w.mail.length, 0);
    await w.run({ problems, now: T0 + 5 * MIN });
    assert.deepEqual(w.to(), [INFO]);
    assert.ok(w.mail[0].text.includes('paypal | timeout | failed runs 3'));
  });

  it('rows the ledger can’t read are counted in an integration alert at once', async () => {
    const w = world();
    await w.run({ problems: [{ part: 'ledger', failure: 'corrupt-rows', rows: 0 }] });
    assert.equal(w.mail.length, 0);
    await w.run({ problems: [{ part: 'ledger', failure: 'corrupt-rows', rows: 2 }] });
    assert.deepEqual(w.to(), [INFO]);
    assert.ok(w.mail[0].text.includes('ledger | corrupt-rows | rows 2'));
  });

  it('the processor passes on the ledger’s count', async () => {
    const run = (ledger) => processDue({ ledger, now: T0, leaseMs: MIN, limit: 10, steps: {} });
    assert.equal((await run(new MemoryLedger())).unreadable, 0);
    assert.equal((await run(Object.assign(new MemoryLedger(), { unreadable: 2 }))).unreadable, 2);
  });

  it('a missing or malformed list is logged with a fixed label, and the other category still sends', async () => {
    const work = { items: [failing(1)], problems: [{ part: 'ledger', failure: 'corrupt-rows', rows: 1 }] };
    for (const bad of [undefined, '', 'not-an-address', `${ACCOUNTS};${GIFT_AID}`, listOf(MAX_MAILBOXES + 1)]) {
      const w = world({ env: { ...ENV, DONATION_ALERT_TO: bad } });
      await w.run(work);
      assert.deepEqual(w.to(), [INFO]);
      assert.deepEqual(w.logs, ['donation alerts not sent: DONATION_ALERT_TO is missing or not a list of 1 to 20 addresses']);
    }
    const w = world({ env: { DONATION_ALERT_TO: ACCOUNTS } });
    await w.run(work);
    assert.deepEqual(w.to(), [ACCOUNTS]);
    assert.deepEqual(w.logs, ['integration alerts not sent: DONATION_INTEGRATION_ALERT_TO is missing or not a list of 1 to 20 addresses']);
  });

  it('a mailbox listed twice gets one email', () => {
    assert.deepEqual(alertMailboxes({ DONATION_ALERT_TO: ` ${INFO} ,${INFO},` }, 'donation'), [INFO]);
  });
});

describe('when alerts go out (T-100, #192)', () => {
  it('not before the third failure', async () => {
    const w = world();
    await w.run({ items: [failing(1, 'recording', 2)] });
    assert.equal(w.mail.length, 0);
  });

  it('once, also after a restart, then once more after 24 hours', async () => {
    const w = world();
    const items = [failing(1)];
    await w.run({ items });
    await w.run({ items, now: T0 + MIN });
    await w.run({ items, now: T0 + DAY - 1 });
    assert.equal(w.mail.length, 2, 'one for each mailbox');
    await w.run({ items, now: T0 + DAY });
    assert.equal(w.mail.length, 4);
  });

  it('two runs at the same moment send it once', async () => {
    const w = world();
    const items = [failing(1)];
    await Promise.all([w.run({ items }), w.run({ items })]);
    assert.deepEqual(w.to().sort(), [ACCOUNTS, GIFT_AID].sort());
  });

  it('a send that definitely failed is tried again on the next run, for that mailbox only', async () => {
    const w = world();
    const items = [failing(1)];
    w.outcome.of = (m) => (m.to === ACCOUNTS ? { status: 'failed', failure: 'unavailable', diagnostic: { stage: 'token', httpStatus: 503 } } : { status: 'sent', id: 'm' });
    assert.deepEqual(await w.run({ items }), { sent: 1, failed: 1, uncertain: 0 });
    assert.deepEqual(w.logs, ['alert email failed'], 'a failing mail sender still shows in the logs');
    w.outcome.of = () => ({ status: 'sent', id: 'm' });
    await w.run({ items, now: T0 + MIN });
    assert.deepEqual(w.to(), [ACCOUNTS, GIFT_AID, ACCOUNTS]);
  });

  it('a failed repeat keeps the time of the last one sent', async () => {
    const w = world({ env: { DONATION_ALERT_TO: ACCOUNTS } });
    const items = [failing(1)];
    await w.run({ items });
    w.outcome.of = () => ({ status: 'failed', failure: 'unavailable', diagnostic: { stage: 'network', httpStatus: null } });
    await w.run({ items, now: T0 + DAY });
    assert.equal(w.db.sqlite.prepare('SELECT sent_at FROM donation_alerts').get().sent_at, T0);
  });

  it('an uncertain send, or a sender that throws, counts as sent until the next day', async () => {
    for (const of of [
      () => ({ status: 'uncertain', diagnostic: { stage: 'network', httpStatus: null } }),
      () => {
        throw new Error(INFO);
      },
    ]) {
      const w = world({ env: { DONATION_ALERT_TO: ACCOUNTS } });
      let sends = 0;
      w.outcome.of = () => {
        sends += 1;
        return of();
      };
      assert.equal((await w.run({ items: [failing(1)] })).uncertain, 1);
      await w.run({ items: [failing(1)], now: T0 + MIN });
      assert.equal(sends, 1);
      await w.run({ items: [failing(1)], now: T0 + DAY });
      assert.equal(sends, 2);
      assert.ok(w.logs.every((l) => l === 'alert email uncertain'));
    }
  });

  it('a long list goes out over several runs and nothing is left behind', async () => {
    const w = world({ env: { DONATION_ALERT_TO: ACCOUNTS } });
    const items = Array.from({ length: MAX_CLAIMS_PER_RUN + 5 }, (_, i) => failing(i + 1));
    await w.run({ items });
    await w.run({ items, now: T0 + MIN });
    await w.run({ items, now: T0 + 2 * MIN });
    assert.equal(w.mail.length, 2);
    for (const item of items) assert.equal(w.mail.filter((m) => m.text.includes(item.workRef)).length, 1, item.workRef);
  });
});

describe('when the alert history can’t be reached (T-100, #192)', () => {
  it('nothing goes out every run; one integration alert a day does, and each run is logged', async () => {
    const w = world();
    w.db.down.on = true;
    const start = Date.UTC(2026, 11, 28);
    for (let t = start; t < start + DAY; t += 60 * MIN) await w.run({ items: [failing(1)], now: t + 1000 });
    assert.deepEqual(w.to(), [INFO]);
    assert.ok(w.mail[0].text.includes('details-store | alert-history'));
    assert.deepEqual([...new Set(w.logs)], ['alert history unavailable']);
    w.db.down.on = false;
    await w.run({ items: [failing(1)], now: start + DAY + MIN });
    assert.deepEqual(w.to().slice(1), [ACCOUNTS, GIFT_AID], 'the donation alert goes out once it is back');
  });

  it('the first run after the failure sends it, whatever the time of day', async () => {
    const start = Date.UTC(2026, 11, 28);
    for (const first of [0, 5 * MIN - 1, 5 * MIN, 5 * MIN + 1, DAY / 2, DAY - 1]) {
      const w = world();
      w.db.down.on = true;
      await w.run({ now: start + first });
      assert.deepEqual(w.to(), [INFO], String(first));
    }
  });

  it('one run a day at noon sends it every day; a run every minute sends no more than that', async () => {
    const [noon, busy] = [world(), world()];
    noon.db.down.on = busy.db.down.on = true;
    for (let d = 0; d < 3; d++) await noon.run({ now: T0 + d * DAY });
    assert.equal(noon.mail.length, 3);
    const sentAt = [];
    for (let t = T0; t < T0 + 2 * DAY; t += MIN) {
      await busy.run({ now: t });
      if (busy.mail.length > sentAt.length) sentAt.push(t);
    }
    assert.deepEqual(sentAt, [T0, T0 + DAY], 'across midnight too');
  });

  it('separate copies of the server running at the same moment send it once between them', async () => {
    const w = world();
    w.db.down.on = true;
    await Promise.all(Array.from({ length: 10 }, () => w.run()));
    assert.deepEqual(w.to(), [INFO]);
  });

  it('the longest list allowed gets one each a day, also when the list is replaced part-way through', async () => {
    const w = world({ env: { DONATION_INTEGRATION_ALERT_TO: listOf(MAX_MAILBOXES) } });
    w.db.down.on = true;
    for (let i = 0; i < 5; i++) await w.run({ now: T0 + i * MIN });
    assert.equal(w.mail.length, MAX_MAILBOXES);
    assert.equal(new Set(w.to()).size, MAX_MAILBOXES);
    await w.run({ now: T0 + 5 * MIN, env: { DONATION_INTEGRATION_ALERT_TO: listOf(MAX_MAILBOXES, 'new') } });
    assert.equal(w.mail.length, 2 * MAX_MAILBOXES);
    await w.run({ now: T0 + 6 * MIN });
    assert.equal(w.mail.length, 2 * MAX_MAILBOXES, 'the first list is still remembered');
  });

  it('a list that is too long sends nothing without the history, and says why', async () => {
    const w = world({ env: { DONATION_INTEGRATION_ALERT_TO: listOf(MAX_MAILBOXES + 1) } });
    w.db.down.on = true;
    await w.run();
    assert.deepEqual([w.mail.length, w.script.props.ALERT_CLAIMS], [0, undefined]);
    assert.deepEqual(w.logs, ['alert history unavailable', 'integration alerts not sent: DONATION_INTEGRATION_ALERT_TO is missing or not a list of 1 to 20 addresses']);
  });

  it('a send that definitely failed is tried again on the next run, for that mailbox only; an uncertain one is not', async () => {
    const w = world({ env: { DONATION_INTEGRATION_ALERT_TO: `${INFO}, ${ACCOUNTS}` } });
    w.db.down.on = true;
    const bad = (status) => ({ status, failure: 'unavailable', diagnostic: { stage: 'network', httpStatus: null } });
    w.outcome.of = (m) => bad(m.to === INFO ? 'failed' : 'uncertain');
    await w.run();
    w.outcome.of = () => ({ status: 'sent', id: 'm' });
    for (let i = 1; i < 10; i++) await w.run({ now: T0 + i * MIN });
    assert.deepEqual(w.to(), [INFO, ACCOUNTS, INFO]);
  });

  it('with the backup out of reach too, nothing is sent and every run says so; the next run that reaches it sends', async () => {
    const w = world();
    w.db.down.on = true;
    w.script.transport.before = () => {
      throw new Error('simulated network text');
    };
    await w.run();
    assert.equal(w.mail.length, 0);
    assert.deepEqual(w.logs, ['alert history unavailable', 'alert backup unavailable', 'alert backup: a claim was not given back']);
    w.script.transport.before = null;
    await w.run({ now: T0 + MIN });
    assert.deepEqual(w.to(), [INFO]);
  });

  it('a claim whose answer is lost is given back, so the next run sends', async () => {
    const w = world();
    w.db.down.on = true;
    w.script.transport.after = () => {
      throw new Error('simulated network text');
    };
    await w.run();
    assert.equal(w.mail.length, 0);
    w.script.transport.after = null;
    await w.run({ now: T0 + MIN });
    assert.deepEqual(w.to(), [INFO]);
  });

  it('without a backup it is only logged', async () => {
    const w = world();
    w.db.down.on = true;
    await w.run({ backup: null });
    assert.deepEqual([w.mail.length, w.logs], [0, ['alert history unavailable', 'alert backup not configured']]);
    assert.equal(appsScriptAlertBackup({}, async () => assert.fail('no call')), null);
  });

  it('the backup keeps a one-way hash, a random id and a time, and writes to no tab', async () => {
    const w = world();
    w.db.down.on = true;
    await w.run({ items: [failing(1)] });
    const [claim, ...rest] = JSON.parse(w.script.props.ALERT_CLAIMS);
    assert.deepEqual(rest, []);
    assert.deepEqual(Object.keys(claim), ['mailbox', 'claimId', 'until']);
    assert.equal(claim.mailbox, await mailboxKey(INFO));
    assert.match(claim.claimId, /^[0-9a-f]{16}$/);
    assert.equal(claim.until, T0 + DAY);
    assert.deepEqual(w.script.sheets, {});
  });

  it('a missing integration list is logged then too', async () => {
    const w = world({ env: { DONATION_ALERT_TO: ACCOUNTS } });
    w.db.down.on = true;
    await w.run({ now: Date.UTC(2026, 11, 28) });
    assert.deepEqual(w.logs, ['alert history unavailable', 'integration alerts not sent: DONATION_INTEGRATION_ALERT_TO is missing or not a list of 1 to 20 addresses']);
  });

  it('claims made before the history failed are given back', async () => {
    const w = world({ env: { DONATION_ALERT_TO: ACCOUNTS } });
    const real = d1AlertHistory(w.db);
    let n = 0;
    const history = {
      ...real,
      claim: async (...a) => {
        if (++n === 2) throw new Error('down');
        return real.claim(...a);
      },
    };
    const items = [failing(1), failing(2)];
    await w.run({ items, history });
    assert.equal(w.mail.length, 0);
    await w.run({ items, now: T0 + MIN });
    assert.ok(w.mail[0].text.includes(ref(1)) && w.mail[0].text.includes(ref(2)));
  });
});

describe('alerts hold no donor data (T-100, #192)', () => {
  it('only references, steps, categories, counts and times are in the email, the history and the logs', async () => {
    const w = world();
    const item = { ...failing(1), donorEmail: box('donor'), note: 'TOKEN-ALPHA' };
    await w.run({ items: [item], problems: [{ part: 'ledger', failure: 'corrupt-rows', rows: 1, row: 'TOKEN-ALPHA' }] });
    const stored = JSON.stringify(w.db.sqlite.prepare('SELECT * FROM donation_alerts').all());
    for (const text of [...w.mail.flatMap((m) => [m.subject, m.text, m.html]), stored, ...w.logs]) {
      assert.doesNotMatch(text, /TOKEN-ALPHA|@|P-1|SYNTH0|1234|£/);
    }
    assert.ok(stored.includes(await mailboxKey(ACCOUNTS)));
  });

  it('the code names no charity and imports only donation and notification code', () => {
    for (const f of ['lib/donation/alertRouting.ts', 'lib/donation/d1AlertHistory.ts']) {
      const source = readFileSync(f, 'utf8');
      assert.doesNotMatch(source, /mercy|mwt/i);
      for (const [, from] of source.matchAll(/from '([^']+)'/g)) assert.match(from, /^(\.\/|\.\.\/notify\/)/);
    }
  });
});
