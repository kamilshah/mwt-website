// T-102 (#194, OD-3): the encrypted temporary store against a local SQLite database, and the rules for removing
// details. Synthetic data only: the email is assembled at runtime and the postcode comes from privacy-samples.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { donationDetailsStore } from '../../lib/donation/d1Store.ts';
import { MemoryLedger } from '../../lib/donation/ledger.ts';
import { SETTLE_WITHIN_MS, donationSettlementGate, newPayloadRef, removeSettledDetails, reviewOverdueDetails } from '../../lib/donation/temporaryStore.ts';
import { applyEvent, newWorkItem } from '../../lib/donation/workflow.ts';
import { localD1 } from '../helpers/d1-sqlite.mjs';
import { SAMPLE_POSTCODE } from '../helpers/privacy-samples.mjs';

const NOW = Date.UTC(2026, 11, 28, 12);
const DAY = 86_400_000;
const key = (version, byte) => `${version}:${Buffer.alloc(32, byte).toString('base64')}`;
const KEY1 = key(1, 7);
const KEY2 = key(2, 9);
const DETAILS = {
  donor: { firstName: 'Quentin', surname: 'Specimen', email: ['donor', 'example.org'].join('@'), phone: '07000 000000', street: 'Example Way', postcode: SAMPLE_POSTCODE },
  order: { lines: [{ slug: 'example-fund', amountPence: 1000 }], contributionPence: 20 },
};
const parse = (v) => (v && typeof v === 'object' && v.donor && v.order ? v : null);
const allow = async () => null;

let seq = 0;
const newRef = () => ({ workRef: `DW-${(++seq).toString(16).padStart(16, '0')}`, payloadRef: newPayloadRef() });

function open(db, { gate = allow, ...env } = {}) {
  const s = donationDetailsStore({ DONATION_STORE_DB: db, DONATION_STORE_KEY: KEY1, ...env }, { parse, gate });
  assert.equal(s.status, 'on');
  return s.store;
}

describe('temporary donor details: save and read (T-102, #194)', () => {
  it('returns what was saved; the raw table holds no donor or order value', async () => {
    const db = localD1();
    const store = open(db);
    const ref = newRef();
    assert.deepEqual(await store.save(ref, DETAILS, NOW), { status: 'saved' });
    assert.deepEqual(await store.read(ref), { status: 'found', contents: DETAILS });
    const [row] = db.rows();
    assert.deepEqual([row.work_ref, row.payload_ref, row.status, row.key_version, row.created_at, row.expires_at], [ref.workRef, ref.payloadRef, 'held', 1, NOW, NOW + 30 * DAY]);
    const raw = [JSON.stringify(row), Buffer.from(row.contents, 'base64').toString('latin1')].join('\n');
    for (const v of [...Object.values(DETAILS.donor), 'example-fund', 'firstName', 'contributionPence']) assert.ok(!raw.includes(v), v);
  });

  it('saving twice keeps the first contents', async () => {
    const db = localD1();
    const store = open(db);
    const ref = newRef();
    await store.save(ref, DETAILS, NOW);
    const before = db.rows();
    assert.deepEqual(await store.save(ref, { ...DETAILS, order: { lines: [] } }, NOW + 1), { status: 'exists' });
    assert.deepEqual(db.rows(), before);
  });

  it('a reference already used by another checkout is a conflict, and nothing changes', async () => {
    const db = localD1();
    const store = open(db);
    const ref = newRef();
    await store.save(ref, DETAILS, NOW);
    const before = db.rows();
    assert.deepEqual(await store.save({ ...ref, payloadRef: newPayloadRef() }, DETAILS, NOW), { status: 'refused', reason: 'conflict' });
    assert.deepEqual(await store.save({ ...newRef(), payloadRef: ref.payloadRef }, DETAILS, NOW), { status: 'refused', reason: 'conflict' });
    assert.deepEqual(db.rows(), before);
    assert.deepEqual(await store.read({ ...newRef(), payloadRef: ref.payloadRef }), { status: 'missing' }, 'both references must match');
  });

  it('refuses malformed references, unexpected contents and oversized contents', async () => {
    const db = localD1();
    const store = open(db);
    const invalid = { status: 'refused', reason: 'invalid' };
    assert.deepEqual(await store.save({ ...newRef(), workRef: 'Quentin' }, DETAILS, NOW), invalid);
    assert.deepEqual(await store.save({ ...newRef(), payloadRef: 'DP-1' }, DETAILS, NOW), invalid);
    assert.deepEqual(await store.save(newRef(), { donor: {} }, NOW), invalid);
    assert.deepEqual(await store.save(newRef(), undefined, NOW), invalid);
    assert.deepEqual(await store.save(newRef(), { ...DETAILS, note: 'a'.repeat(20_000) }, NOW), invalid);
    assert.equal(db.rows().length, 0);
  });

  it('every record has its own nonce, so equal details never look equal', async () => {
    const db = localD1();
    const store = open(db);
    for (let i = 0; i < 20; i++) await store.save(newRef(), DETAILS, NOW);
    assert.equal(new Set(db.rows().map((r) => r.nonce)).size, 20);
    assert.equal(new Set(db.rows().map((r) => r.contents)).size, 20);
  });

  it('a lost answer is uncertain, never a success; reading back tells which it was', async () => {
    const db = localD1();
    const store = open(db);
    const [lostBefore, lostAfter] = [newRef(), newRef()];
    db.fail.next = 'before';
    assert.deepEqual(await store.save(lostBefore, DETAILS, NOW), { status: 'uncertain' });
    assert.deepEqual(await store.read(lostBefore), { status: 'missing' });
    db.fail.next = 'after';
    assert.deepEqual(await store.save(lostAfter, DETAILS, NOW), { status: 'uncertain' });
    assert.equal((await store.read(lostAfter)).status, 'found');
    db.fail.next = 'before';
    assert.deepEqual(await store.read(lostAfter), { status: 'failed', reason: 'unavailable' });
  });
});

describe('temporary donor details: encryption (T-102, #194)', () => {
  const unreadable = { status: 'failed', reason: 'unreadable' };

  it('a wrong key can not read the details', async () => {
    const db = localD1();
    const ref = newRef();
    await open(db).save(ref, DETAILS, NOW);
    assert.deepEqual(await open(db, { DONATION_STORE_KEY: key(1, 8) }).read(ref), unreadable, 'another key with the same version, as if trial and production were mixed up');
    assert.deepEqual(await open(db, { DONATION_STORE_KEY: KEY2 }).read(ref), unreadable, 'the old key is no longer configured');
  });

  it('altered contents, nonce or key version are refused', async () => {
    const db = localD1();
    const store = open(db, { DONATION_STORE_KEY: KEY2, DONATION_STORE_KEY_PREVIOUS: KEY1 });
    const flip = (b64) => {
      const b = Buffer.from(b64, 'base64');
      b[0] ^= 1;
      return b.toString('base64');
    };
    for (const change of [(r) => ['contents', flip(r.contents)], (r) => ['nonce', flip(r.nonce)], () => ['key_version', 1], () => ['contents', '%%%']]) {
      const ref = newRef();
      await store.save(ref, DETAILS, NOW);
      const row = db.rows().find((r) => r.work_ref === ref.workRef);
      const [column, value] = change(row);
      db.sqlite.prepare(`UPDATE temporary_details SET ${column} = ? WHERE work_ref = ?`).run(value, ref.workRef);
      assert.deepEqual(await store.read(ref), unreadable, column);
    }
  });

  it("contents moved to another donation's record are refused", async () => {
    const db = localD1();
    const store = open(db);
    const [a, b] = [newRef(), newRef()];
    await store.save(a, DETAILS, NOW);
    await store.save(b, DETAILS, NOW);
    const from = db.rows().find((r) => r.work_ref === a.workRef);
    db.sqlite.prepare('UPDATE temporary_details SET contents = ?, nonce = ? WHERE work_ref = ?').run(from.contents, from.nonce, b.workRef);
    assert.deepEqual(await store.read(b), unreadable);
    db.sqlite.prepare('UPDATE temporary_details SET work_ref = ? WHERE work_ref = ?').run('DW-ffffffffffffffff', a.workRef);
    assert.deepEqual(await store.read({ ...a, workRef: 'DW-ffffffffffffffff' }), unreadable, 'the work reference itself is bound');
  });

  it('after a key change, old records stay readable and new ones use the new key', async () => {
    const db = localD1();
    const [older, newer] = [newRef(), newRef()];
    await open(db).save(older, DETAILS, NOW);
    const rotated = open(db, { DONATION_STORE_KEY: KEY2, DONATION_STORE_KEY_PREVIOUS: KEY1 });
    await rotated.save(newer, DETAILS, NOW);
    assert.equal((await rotated.read(older)).status, 'found');
    assert.equal((await rotated.read(newer)).status, 'found');
    assert.deepEqual(db.rows().map((r) => r.key_version).sort(), [1, 2]);
    assert.deepEqual(await open(db).read(newer), unreadable);
  });

  it('is off, so checkout fails closed, unless the database and a valid key are configured', () => {
    const db = localD1();
    const short = `1:${Buffer.alloc(16, 7).toString('base64')}`;
    const off = [
      {},
      { DONATION_STORE_DB: db },
      { DONATION_STORE_KEY: KEY1 },
      { DONATION_STORE_DB: db, DONATION_STORE_KEY: '' },
      { DONATION_STORE_DB: db, DONATION_STORE_KEY: KEY1.slice(2) },
      { DONATION_STORE_DB: db, DONATION_STORE_KEY: short },
      { DONATION_STORE_DB: db, DONATION_STORE_KEY: KEY2, DONATION_STORE_KEY_PREVIOUS: 'x' },
      { DONATION_STORE_DB: db, DONATION_STORE_KEY: KEY1, DONATION_STORE_KEY_PREVIOUS: key(1, 9) },
    ];
    for (const env of off) assert.deepEqual(donationDetailsStore(env, { parse, gate: allow }), { status: 'off' });
  });
});

// ---- Removal ----------------------------------------------------------------------------------------------

const STAGES = {
  done: (stage, ref) => [[{ type: 'stage-started', stage }], [{ type: 'stage-done', stage, ref }]],
  failed: (stage) => [[{ type: 'stage-started', stage }], [{ type: 'stage-failed', stage, failure: 'unavailable' }]],
  manual: (stage) => [[{ type: 'stage-started', stage }], [{ type: 'stage-failed', stage, failure: 'unavailable' }], [{ type: 'stage-resolved-manually', stage }, 'owner']],
};
const PAID = [[{ type: 'order-created', orderId: 'SYNTH0ORDER0001' }], [{ type: 'capture-requested' }], [{ type: 'capture-verified', captureId: 'SYNTH0CAPTURE0001', amountPence: 1020, currency: 'GBP' }]];

/** A stored donation with its details held, moved on by `events`, and a Sheet lookup that answers `lookup`. */
async function donation(events, lookup = { status: 'done' }) {
  const db = localD1();
  const ledger = new MemoryLedger();
  const ref = newRef();
  let item = newWorkItem({ ...ref, amountPence: 1020, now: NOW });
  for (const [event, actor = 'system'] of events(ref)) item = applyEvent(item, event, NOW, actor);
  await ledger.create(item);
  const lookups = [];
  const lookupRecord = async (i) => {
    lookups.push(i.workRef);
    if (lookup instanceof Error) throw lookup;
    return lookup.status === 'done' ? { status: 'done', ref: i.workRef } : lookup;
  };
  const store = open(db, { gate: donationSettlementGate({ ledger, lookupRecord }) });
  await store.save(ref, DETAILS, NOW);
  return { db, ledger, ref, store, lookups };
}

describe('temporary donor details: removal is refused until nothing needs them (T-102, #194)', () => {
  const settledPaid = (r) => [...PAID, ...STAGES.done('recording', r.workRef), ...STAGES.done('receipt', `${r.workRef}-receipt`)];
  const unsuccessful = (type) => (r) => [PAID[0], [{ type }], ...STAGES.done('recording', r.workRef)];

  const refused = [
    ['the payment has not started', () => [], 'workflow-incomplete'],
    ['the order is open', () => [PAID[0]], 'workflow-incomplete'],
    ['the capture outcome is unknown', () => [...PAID.slice(0, 2), [{ type: 'capture-unknown' }]], 'workflow-incomplete'],
    ['paid but not recorded', () => PAID, 'workflow-incomplete'],
    ['paid and the recording keeps failing', () => [...PAID, ...STAGES.failed('recording')], 'workflow-incomplete'],
    ['recorded but the receipt is outstanding', (r) => [...PAID, ...STAGES.done('recording', r.workRef)], 'workflow-incomplete'],
    ['failed and not recorded', () => [PAID[0], [{ type: 'payment-failed' }]], 'workflow-incomplete'],
    ['cancelled and not recorded', () => [PAID[0], [{ type: 'payment-cancelled' }]], 'workflow-incomplete'],
    ['the Sheet has none or only some of the lines', settledPaid, 'not-recorded', { status: 'not-done' }],
    ['the Sheet lookup can not tell', settledPaid, 'not-confirmed', { status: 'failed', failure: 'timeout' }],
    ['the Sheet lookup throws', settledPaid, 'unavailable', new Error('private')],
    ['the failed record is missing from the Sheet', unsuccessful('payment-failed'), 'not-recorded', { status: 'not-done' }],
  ];
  for (const [name, events, reason, lookup] of refused) {
    it(`refused: ${name}`, async () => {
      const t = await donation(events, lookup);
      const before = t.db.rows();
      assert.deepEqual(await removeSettledDetails({ ...t, now: NOW }), { status: 'kept', reason });
      assert.deepEqual(t.db.rows(), before);
      assert.equal((await t.ledger.get(t.ref.workRef)).payloadRemoved, false);
      assert.equal((await t.store.read(t.ref)).status, 'found');
    });
  }

  const allowed = [
    ['paid, recorded and receipted', settledPaid],
    ['a failed payment, once its record is written', unsuccessful('payment-failed')],
    ['an abandoned payment, once its record is written', unsuccessful('payment-cancelled')],
    ['the receipt was settled by the owner', (r) => [...PAID, ...STAGES.done('recording', r.workRef), ...STAGES.manual('receipt')]],
  ];
  for (const [name, events] of allowed) {
    it(`allowed: ${name}`, async () => {
      const t = await donation(events);
      assert.deepEqual(await removeSettledDetails({ ...t, now: NOW + 5 }), { status: 'removed' });
      assert.deepEqual(t.lookups, [t.ref.workRef], 'the permanent record was looked up first');
      const [row] = t.db.rows();
      assert.deepEqual([row.status, row.contents, row.nonce, row.removed_at], ['removed', '', '', NOW + 5]);
      assert.deepEqual(await t.store.read(t.ref), { status: 'removed' });
      assert.equal((await t.ledger.get(t.ref.workRef)).payloadRemoved, true);
      assert.deepEqual(await removeSettledDetails({ ...t, now: NOW + 9 }), { status: 'removed' }, 'safe to repeat');
      assert.equal(t.db.rows()[0].removed_at, NOW + 5);
      assert.deepEqual(await t.store.save(t.ref, DETAILS, NOW), { status: 'refused', reason: 'removed' }, 'never stored again');
    });
  }

  it("allowed without a lookup when the owner settled the recording by hand, but only with the owner's audit entry", async () => {
    const t = await donation(() => [...PAID, ...STAGES.manual('recording'), ...STAGES.manual('receipt')], { status: 'not-done' });
    const item = await t.ledger.get(t.ref.workRef);
    const stripped = { ...item, version: item.version + 1, audit: item.audit.filter((a) => a.event !== 'stage-resolved-manually').concat(item.audit.filter((a) => a.event === 'stage-resolved-manually').slice(1)) };
    await t.ledger.update(item.workRef, item.version, stripped);
    assert.deepEqual(await t.store.remove(t.ref, NOW), { status: 'kept', reason: 'workflow-incomplete' }, 'one of the two owner entries is missing');
    await t.ledger.update(item.workRef, stripped.version, { ...item, version: stripped.version + 1 });
    assert.deepEqual(await t.store.remove(t.ref, NOW), { status: 'removed' });
    assert.deepEqual(t.lookups, []);
  });

  it('refused when the work item is unknown or names other details; an unknown reference is not found', async () => {
    const t = await donation(settledPaid);
    const item = await t.ledger.get(t.ref.workRef);
    await t.ledger.update(item.workRef, item.version, { ...item, version: item.version + 1, payloadRef: newPayloadRef() });
    assert.deepEqual(await t.store.remove(t.ref, NOW), { status: 'kept', reason: 'no-work-item' });
    const orphan = newRef();
    await t.store.save(orphan, DETAILS, NOW);
    assert.deepEqual(await t.store.remove(orphan, NOW), { status: 'kept', reason: 'no-work-item' });
    assert.deepEqual(await t.store.remove(newRef(), NOW), { status: 'kept', reason: 'not-found' });
  });

  it('a lost answer keeps the work item unmarked, and repeating finishes the job', async () => {
    const t = await donation(settledPaid);
    Object.assign(t.db.fail, { next: 'after', match: /^UPDATE/ });
    assert.deepEqual(await removeSettledDetails({ ...t, now: NOW }), { status: 'kept', reason: 'unavailable' });
    assert.equal((await t.ledger.get(t.ref.workRef)).payloadRemoved, false);
    assert.deepEqual(await removeSettledDetails({ ...t, now: NOW }), { status: 'removed' });
    assert.equal((await t.ledger.get(t.ref.workRef)).payloadRemoved, true);
  });
});

describe('temporary donor details: the 30-day date (T-102, #194; owner decision, 28 December 2026)', () => {
  it('nothing is overdue before the date; at the date an unrecorded paid donation is reported and kept, however old', async () => {
    const t = await donation(() => PAID);
    assert.equal(SETTLE_WITHIN_MS, 30 * DAY);
    assert.deepEqual(await reviewOverdueDetails({ ...t, now: NOW + 30 * DAY - 1, limit: 10 }), []);
    for (const now of [NOW + 30 * DAY, NOW + 400 * DAY]) {
      assert.deepEqual(await reviewOverdueDetails({ ...t, now, limit: 10 }), [{ ...t.ref, expiresAt: NOW + 30 * DAY, result: { status: 'kept', reason: 'workflow-incomplete' } }]);
      assert.equal((await t.store.read(t.ref)).status, 'found');
    }
  });

  it('settled details past the date are removed, and are not reported again', async () => {
    const t = await donation((r) => [...PAID, ...STAGES.done('recording', r.workRef), ...STAGES.done('receipt', `${r.workRef}-receipt`)]);
    const now = NOW + 31 * DAY;
    assert.deepEqual((await reviewOverdueDetails({ ...t, now, limit: 10 })).map((r) => r.result), [{ status: 'removed' }]);
    assert.deepEqual(await reviewOverdueDetails({ ...t, now, limit: 10 }), []);
  });

  it('lists the oldest first, up to the limit, by reference and date only', async () => {
    const db = localD1();
    const store = open(db);
    const refs = [newRef(), newRef(), newRef()];
    for (const [i, days] of [[0, 2], [1, 0], [2, 1]]) await store.save(refs[i], DETAILS, NOW + days * DAY);
    const list = await store.overdue(NOW + 60 * DAY, 2);
    assert.deepEqual(list, [{ ...refs[1], expiresAt: NOW + 30 * DAY }, { ...refs[2], expiresAt: NOW + 31 * DAY }]);
  });
});

describe('temporary donor details: nothing leaks and few can use it (T-102, #194)', () => {
  it('no log, result or error holds donor details, the key or a database message', async (t) => {
    const lines = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug']) t.mock.method(console, m, (...a) => lines.push(a.join(' ')));
    const db = localD1();
    const store = open(db);
    const wrong = open(db, { DONATION_STORE_KEY: key(1, 8) });
    const ref = newRef();
    const out = [await store.save(ref, DETAILS, NOW), await wrong.read(ref)];
    for (const call of [() => store.save(newRef(), DETAILS, NOW), () => store.read(ref), () => store.remove(ref, NOW)]) {
      db.fail.next = 'before';
      out.push(await call());
    }
    db.fail.next = 'before';
    await assert.rejects(store.overdue(NOW, 5), (err) => out.push(String(err), String(err.cause)) && err.message === 'temporary store unavailable');
    assert.deepEqual(lines, []);
    const text = JSON.stringify(out);
    for (const v of [...Object.values(DETAILS.donor), KEY1.slice(2), 'donor text']) assert.ok(!text.includes(v), v);
  });

  it('only the donation functions may import the store; it holds no charity-specific text', () => {
    const files = (dir) => readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => /\.(ts|tsx)$/.test(f));
    const users = ['app', 'components', 'functions', 'lib'].flatMap(files).filter((f) => /from\s+['"][^'"]*(temporaryStore|d1Store)(\.ts)?['"]/.test(readFileSync(f, 'utf8')));
    assert.deepEqual(users.filter((f) => !/^(functions\/api\/donate|lib\/donation)\//.test(f)), []);
    for (const f of ['lib/donation/temporaryStore.ts', 'lib/donation/d1Store.ts']) {
      const text = readFileSync(f, 'utf8');
      assert.doesNotMatch(text, /mercy|mwt|content\/|lib\/site|from '(next|react|@\/)/i, f);
    }
  });
});
