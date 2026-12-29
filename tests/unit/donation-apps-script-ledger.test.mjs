// T-086 (#160): the Apps Script ledger (integrations/google-sheet/Donations.gs) and its Cloudflare-side adapter
// (lib/donation/appsScriptLedger.ts). The adapter is wired through a fake fetch into the sandboxed script and must
// pass the SAME WorkLedger contract as MemoryLedger. Synthetic data only; no network or Google calls.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AppsScriptLedger,
  DEFAULT_TIMEOUT_MS,
  DonationScriptError,
  MAX_DUE,
  REQUEST_ID_PREFIX,
  appsScriptLedger,
  donationScriptCaller,
  isWorkItem,
  newRequestId,
} from '../../lib/donation/appsScriptLedger.ts';
import { recordEvent } from '../../lib/donation/ledger.ts';
import { newWorkItem } from '../../lib/donation/workflow.ts';
import { LEDGER_ENV, LEDGER_SECRET, LEDGER_URL, loadDonationsScript, signedBody } from '../helpers/donations-apps-script.mjs';
import { ledgerContract } from '../helpers/ledger-contract.mjs';

const NOW = Date.UTC(2026, 11, 6, 12);
const REF = 'DW-00000000000000b1';

function setup(opts = {}) {
  const script = loadDonationsScript({ clock: { now: NOW }, ...opts });
  const setupResult = appsScriptLedger(LEDGER_ENV, script.fetch, { now: () => script.clock.now });
  assert.equal(setupResult.status, 'on');
  return { script, ledger: setupResult.ledger };
}

describe('AppsScriptLedger + Donations.gs meet the WorkLedger contract (#160)', () =>
  ledgerContract((clock = { now: NOW }) => setup({ clock }).ledger));

describe('appsScriptLedger configuration (#160)', () => {
  const fetch = async () => {
    throw new Error('must not be called');
  };
  it('is off unless both variables are set and the URL is an https://script.google.com/ web app', () => {
    assert.deepEqual(appsScriptLedger({}, fetch), { status: 'off' });
    assert.deepEqual(appsScriptLedger({ DONATION_LEDGER_URL: LEDGER_URL }, fetch), { status: 'off' });
    assert.deepEqual(appsScriptLedger({ DONATION_LEDGER_SECRET: 's' }, fetch), { status: 'off' });
    assert.deepEqual(appsScriptLedger({ DONATION_LEDGER_URL: 'https://example.org/exec', DONATION_LEDGER_SECRET: 's' }, fetch), { status: 'off' });
    assert.deepEqual(appsScriptLedger({ DONATION_LEDGER_URL: 'http://script.google.com/x', DONATION_LEDGER_SECRET: 's' }, fetch), { status: 'off' });
    assert.equal(appsScriptLedger(LEDGER_ENV, fetch).status, 'on');
  });
});

describe('Donations.gs ledger: Workflow tab (#160)', () => {
  it('stores one PII-free row per work reference and updates it in place', async () => {
    const { script, ledger } = setup();
    const { item } = await ledger.create(newWorkItem({ workRef: REF, amountPence: 2500, payloadRef: 'DP-00000000000000c1', now: NOW }));
    await ledger.create(item);
    await recordEvent(ledger, REF, { type: 'order-created', orderId: 'ORDER-1' }, NOW + 1);
    const rows = script.sheets.Workflow.data;
    assert.deepEqual(rows[0], ['Work reference', 'Version', 'Created', 'Updated', 'Payment', 'Recording', 'Receipt', 'Lease', 'Item (JSON)']);
    assert.equal(rows.length, 2, 'one row per work item');
    assert.equal(rows[1][0], REF);
    assert.equal(rows[1][1], 2);
    assert.equal(rows[1][4], 'order-created');
    assert.equal(JSON.parse(rows[1][8]).payment.orderId, 'ORDER-1');
  });

  it('refuses a work item with any extra field (no personal data can be smuggled into the ledger)', async () => {
    const { script, ledger } = setup();
    const item = { ...newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW }), email: ['donor', 'example.org'].join('@') };
    await assert.rejects(ledger.create(item), (err) => err instanceof DonationScriptError && err.failure === 'rejected' && !err.uncertain);
    const nested = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW });
    nested.payment.name = 'TOKEN-ALPHA';
    await assert.rejects(ledger.create(nested), (err) => err.failure === 'rejected');
    assert.equal(script.sheets.Workflow, undefined, 'nothing written');
  });

  it('validates references, states, numbers and sizes strictly', async () => {
    const { ledger } = setup();
    const base = () => newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW });
    const bad = [
      { ...base(), workRef: 'DW-XYZ' },
      { ...base(), amountPence: 1.5 },
      { ...base(), amountPence: 0 },
      { ...base(), version: 0 },
      { ...base(), currency: 'USD' },
      { ...base(), payloadRef: '=HYPERLINK("x")' },
      { ...base(), payment: { state: 'paid', orderId: null, captureId: null } },
      { ...base(), recording: { ...base().recording, state: 'lost' } },
      { ...base(), audit: [{ at: 1, event: 'made-up', actor: 'system' }] },
      { ...base(), audit: Array.from({ length: 401 }, () => ({ at: 1, event: 'capture-requested', actor: 'system' })) },
    ];
    for (const item of bad) await assert.rejects(ledger.create(item), (err) => err.failure === 'rejected');
    await assert.rejects(ledger.get('DW-1'), (err) => err.failure === 'rejected');
    await assert.rejects(ledger.claim(REF, 'bad worker!', 1000), (err) => err.failure === 'rejected');
    await assert.rejects(ledger.claim(REF, 'w1', 0), (err) => err.failure === 'rejected');
    await assert.rejects(ledger.claim(REF, 'w1', 3_600_001), (err) => err.failure === 'rejected');
  });

  it('due asks for at most 50 items per call and returns nothing for a zero limit', async () => {
    const { script, ledger } = setup();
    let asked = null;
    script.transport.before = (init) => (asked = JSON.parse(init.body).record);
    assert.deepEqual(await ledger.due(NOW, 500), []);
    assert.equal(asked.limit, 50);
    const calls = script.transport.calls;
    assert.deepEqual(await ledger.due(NOW, 0), []);
    assert.equal(script.transport.calls, calls, 'no call for a zero limit');
  });

  it('every operation runs under the script lock with a bounded wait, and releases it', async () => {
    const { script, ledger } = setup();
    await ledger.create(newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW }));
    await ledger.get(REF);
    assert.deepEqual(script.lockLog, [['try', 10000], ['release'], ['try', 10000], ['release']]);
  });
});

describe('Donations.gs backup alert claims (T-100, #192)', () => {
  const [BOX, OTHER, A, B, C] = ['a1', 'a2', 'c1', 'c2', 'c3'].map((v) => v.padStart(16, '0'));
  const DAY = 86_400_000;
  const start = () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    const ask = (record) => script.post(signedBody(record, { ts: script.clock.now }));
    return {
      script,
      claim: (claimId, over = {}) => ask({ op: 'alert.claim', mailbox: BOX, claimId, repeatEveryMs: DAY, ...over }),
      release: (claimId, over = {}) => ask({ op: 'alert.release', mailbox: BOX, claimId, ...over }),
    };
  };
  const yes = { ok: true, result: { claimed: true } };
  const no = { ok: true, result: { claimed: false } };
  const bad = { ok: false, error: 'bad-request' };

  it('says yes once in each period for each mailbox, by the script’s own clock and under its lock', () => {
    const { script, claim } = start();
    assert.deepEqual(claim(A), yes);
    assert.deepEqual(claim(B), no);
    assert.deepEqual(claim(B, { mailbox: OTHER }), yes);
    script.clock.now = NOW + DAY - 1;
    assert.deepEqual(claim(B), no);
    script.clock.now = NOW + DAY;
    assert.deepEqual(claim(B), yes);
    assert.equal(script.lockLog.length, 10);
  });

  it('a release ends only its own claim, and stops that claim if it arrives later', () => {
    const { claim, release } = start();
    claim(A);
    release(B);
    assert.deepEqual(claim(C), no, 'another run’s claim stays');
    release(A);
    assert.deepEqual(claim(A), no, 'the released claim can’t come back');
    assert.deepEqual(claim(B), yes);
  });

  it('a hand-edited property can’t silence alerts', () => {
    for (const value of ['not JSON', '{}', '[null,{"mailbox":1}]', JSON.stringify([{ mailbox: BOX, claimId: A, until: NOW + 30 * DAY }])]) {
      const { script, claim } = start();
      script.props.ALERT_CLAIMS = value;
      assert.deepEqual(claim(B), yes, value);
      assert.deepEqual(claim(A), no, 'then the limit holds again');
    }
  });

  it('refuses anything but a hash, an id and a sensible period', () => {
    const { script, claim, release } = start();
    for (const over of [{ mailbox: ['a', 'example.org'].join('@') }, { claimId: 'x' }, { repeatEveryMs: 0 }, { repeatEveryMs: 32 * DAY }, { extra: 1 }]) assert.deepEqual(claim(A, over), bad);
    assert.deepEqual(release('x'), bad);
    assert.equal(script.props.ALERT_CLAIMS, undefined);
  });

  it('keeps at most 60 claims, in under 6 KB, and drops ended ones before live ones', () => {
    const { script, claim, release } = start();
    const box = (i) => ({ mailbox: i.toString(16).padStart(16, '0') });
    for (let i = 0; i < 60; i++) claim(A, box(i));
    release(A, box(59)); // the newest, but ended
    assert.deepEqual(claim(A, box(60)), yes);
    assert.equal(JSON.parse(script.props.ALERT_CLAIMS).length, 60);
    assert.ok(script.props.ALERT_CLAIMS.length < 6000);
    for (let i = 0; i < 59; i++) assert.deepEqual(claim(B, box(i)), no, String(i));
  });
});

describe('Donations.gs signed requests (#160)', () => {
  const record = { op: 'ledger.get', workRef: REF };

  it('accepts a correctly signed, fresh request', () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    assert.deepEqual(script.post(signedBody(record, { ts: NOW })), { ok: true, result: { item: null } });
  });

  it('refuses a bad, missing or wrong-secret signature with a fixed answer', () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    const good = signedBody(record, { ts: NOW });
    assert.deepEqual(script.post({ ...good, sig: 'f'.repeat(64) }), { ok: false, error: 'bad-signature' });
    const unsigned = { ...good };
    delete unsigned.sig;
    assert.deepEqual(script.post(unsigned), { ok: false, error: 'bad-signature' });
    assert.deepEqual(script.post(signedBody(record, { ts: NOW, secret: 'another-secret' })), { ok: false, error: 'bad-signature' });
    assert.deepEqual(script.post({ ...good, record: { op: 'ledger.get', workRef: 'DW-00000000000000b2' } }), { ok: false, error: 'bad-signature' }, 'a changed record');
  });

  it('refuses a stale or future timestamp (over 5 minutes)', () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    assert.deepEqual(script.post(signedBody(record, { ts: NOW - 5 * 60 * 1000 - 1 })), { ok: false, error: 'stale' });
    assert.deepEqual(script.post(signedBody(record, { ts: NOW + 5 * 60 * 1000 + 1 })), { ok: false, error: 'stale' });
    assert.deepEqual(script.post({ ...signedBody(record, { ts: NOW }), v: 2 }), { ok: false, error: 'stale' });
  });

  it('refuses when the script has no secret configured', () => {
    const script = loadDonationsScript({ secret: null, clock: { now: NOW } });
    assert.deepEqual(script.post(signedBody(record, { ts: NOW })), { ok: false, error: 'not-configured' });
  });

  it('refuses oversized, malformed or unknown requests, even when signed', () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    assert.deepEqual(script.postRaw('x'.repeat(100001)).body, { ok: false, error: 'bad-request' });
    assert.deepEqual(script.postRaw('{not json').body, { ok: false, error: 'error' });
    assert.deepEqual(script.postRaw('').body, { ok: false, error: 'bad-request' });
    assert.deepEqual(script.postRaw('[1,2]').body, { ok: false, error: 'bad-request' });
    assert.deepEqual(script.post({ ...signedBody(record, { ts: NOW, id: 'GA-1234abcd' }) }), { ok: false, error: 'bad-request' }, 'request id format');
    assert.deepEqual(script.post(signedBody({ op: 'ledger.drop', workRef: REF }, { ts: NOW })), { ok: false, error: 'bad-request' });
    assert.deepEqual(script.post(signedBody({ op: 'ledger.get', workRef: REF, extra: 1 }, { ts: NOW })), { ok: false, error: 'bad-request' });
    assert.deepEqual(script.post(signedBody({ op: 'ledger.due', now: NOW, limit: 51, start: 0 }, { ts: NOW })), { ok: false, error: 'bad-request' });
    for (const start of [-1, 0.5, '0', null])
      for (const op of ['ledger.due', 'ledger.settled']) assert.deepEqual(script.post(signedBody({ op, now: NOW, limit: 1, start }, { ts: NOW })), { ok: false, error: 'bad-request' });
  });

  it('answers "busy" without running anything when the script lock is held', async () => {
    const { script, ledger } = setup({ lock: { available: false } });
    await assert.rejects(ledger.create(newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW })), (err) => {
      assert.ok(err instanceof DonationScriptError);
      assert.equal(err.failure, 'unavailable');
      assert.equal(err.uncertain, false, 'the lock was not taken, so nothing ran');
      return true;
    });
    assert.equal(script.sheets.Workflow, undefined);
    assert.deepEqual(script.post(signedBody(record, { ts: NOW })), { ok: false, error: 'busy' });
  });

  it('never echoes request data back: errors are fixed strings, and create/update answer without the item', () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    const marker = 'MARKER-zz91';
    const item = { ...newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW }), note: marker };
    for (const body of [signedBody({ op: 'ledger.create', item }, { ts: NOW }), { ...signedBody({ op: 'ledger.create', item }, { ts: NOW }), sig: 'x' }]) {
      const { text } = script.postRaw(JSON.stringify(body));
      assert.ok(!text.includes(marker));
    }
    assert.ok(!script.postRaw(`{"x":"${marker}"`).text.includes(marker));
    const good = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: 'MARKER-zz92', now: NOW });
    assert.deepEqual(script.post(signedBody({ op: 'ledger.create', item: good }, { ts: NOW })), { ok: true, result: { created: true } });
    const next = { ...good, version: 2 };
    assert.deepEqual(script.post(signedBody({ op: 'ledger.update', workRef: REF, expectedVersion: 1, item: next }, { ts: NOW })), { ok: true, result: { ok: true } });
  });

  it('stores text cells so they cannot run as formulas', () => {
    const script = loadDonationsScript({ clock: { now: NOW } });
    // The only free-text cells are the work reference and states, which are validated; the JSON cells start with "{".
    const item = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: 'P-1', now: NOW });
    script.post(signedBody({ op: 'ledger.create', item }, { ts: NOW }));
    script.post(signedBody({ op: 'ledger.claim', workRef: REF, worker: 'w-1', leaseMs: 1000 }, { ts: NOW }));
    for (const cell of script.sheets.Workflow.data[1]) if (typeof cell === 'string') assert.doesNotMatch(cell, /^[=+\-@\t\r]/);
    assert.equal(script.context.cell_('=1+1'), "'=1+1");
    assert.equal(script.context.cell_('+44 1'), "'+44 1");
    assert.equal(script.context.cell_('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(script.context.cell_('-2'), "'-2");
  });
});

describe('AppsScriptLedger transport failures are typed and never carry a body (#160)', () => {
  const caller = (fetch) => donationScriptCaller(LEDGER_ENV, fetch, { now: () => NOW, timeoutMs: 20 });
  const fails = async (fetch, failure, uncertain) => {
    const ledger = new AppsScriptLedger(caller(fetch));
    await assert.rejects(ledger.get(REF), (err) => {
      assert.ok(err instanceof DonationScriptError);
      assert.equal(err.failure, failure);
      assert.equal(err.uncertain, uncertain);
      assert.doesNotMatch(err.message, /SECRET-BODY|DW-/);
      return true;
    });
  };

  it('maps network errors, timeouts, HTTP errors and bad answers to uncertain failures', async () => {
    await fails(async () => {
      throw new TypeError('network SECRET-BODY');
    }, 'unavailable', true);
    await fails(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        }),
      'timeout',
      true,
    );
    await fails(async () => ({ ok: false, status: 500, text: async () => 'SECRET-BODY' }), 'unavailable', true);
    await fails(async () => ({ ok: true, status: 200, text: async () => '<html>SECRET-BODY' }), 'invalid-response', true);
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"SECRET-BODY"}' }), 'invalid-response', true);
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":true,"result":{"item":{"workRef":"x"}}}' }), 'invalid-response', true);
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"error"}' }), 'unavailable', true);
  });

  it('maps fixed refusals to certain failures (nothing ran)', async () => {
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"bad-signature"}' }), 'misconfigured', false);
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"stale"}' }), 'misconfigured', false);
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"bad-request"}' }), 'rejected', false);
    await fails(async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"busy"}' }), 'unavailable', false);
  });

  it('a lost answer after a write is safe to repeat: create is idempotent and update re-reads through recordEvent', async () => {
    const { script, ledger } = setup();
    script.transport.after = () => {
      throw new TypeError('connection reset');
    };
    const item = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW });
    await assert.rejects(ledger.create(item), (err) => err.uncertain === true);
    script.transport.after = null;
    assert.equal((await ledger.create(item)).created, false, 'the retry finds the stored item');
    // The update is written, then its answer is lost.
    let op = null;
    script.transport.before = (init) => (op = JSON.parse(init.body).record.op);
    script.transport.after = () => {
      if (op !== 'ledger.update') return;
      script.transport.after = null;
      throw new TypeError('connection reset');
    };
    await assert.rejects(recordEvent(ledger, REF, { type: 'order-created', orderId: 'O-1' }, NOW + 1));
    const again = await recordEvent(ledger, REF, { type: 'order-created', orderId: 'O-1' }, NOW + 2);
    assert.equal(again.ok && again.changed, false, 'already stored: the repeat is a no-op');
    assert.equal((await ledger.get(REF)).version, 2);
  });

  it('signs each request with a DR- request id and posts it with redirects followed', async () => {
    let seen;
    const fetch = async (url, init) => {
      seen = { url, init };
      return { ok: true, status: 200, text: async () => '{"ok":true,"result":{"item":null}}' };
    };
    assert.equal(await new AppsScriptLedger(caller(fetch)).get(REF), null);
    const body = JSON.parse(seen.init.body);
    assert.equal(seen.url, LEDGER_URL);
    assert.equal(seen.init.redirect, 'follow');
    assert.match(body.id, /^DR-[0-9a-f]{16}$/);
    assert.equal(body.ts, NOW);
    assert.deepEqual(body, signedBody(body.record, { ts: NOW, id: body.id, secret: LEDGER_SECRET }));
  });

  it('isWorkItem accepts only well-formed items', () => {
    const item = newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW });
    assert.equal(isWorkItem(item), true);
    assert.equal(isWorkItem({ ...item, extra: 1 }), false);
    assert.equal(isWorkItem({ ...item, version: 0 }), false);
    assert.equal(isWorkItem(null), false);
  });
});

// Owner direction 2026-12-07 (#168): these bounds are decided technical defaults, documented with their rationale in
// docs/DONATION-WORKFLOW.md "Decided technical defaults". The tests pin each value and the reason it is safe.
describe('Donations.gs decided technical defaults (#160, #168)', () => {
  it('pins the documented bounds, and the adapter clamps due to the same limit as the script', () => {
    const { context } = loadDonationsScript();
    assert.equal(context.MAX_AGE_MS, 5 * 60 * 1000);
    assert.equal(context.MAX_BODY_CHARS, 100_000);
    assert.equal(context.MAX_ITEM_CHARS, 40_000);
    assert.ok(context.MAX_ITEM_CHARS < 50_000, 'an item always fits in one Sheet cell (50,000 characters)');
    assert.ok(context.MAX_ITEM_CHARS < context.MAX_BODY_CHARS, 'a maximal item fits in a request');
    assert.equal(context.MAX_AUDIT, 400);
    assert.equal(context.MAX_DUE, 50);
    assert.equal(MAX_DUE, context.MAX_DUE);
    assert.equal(context.MAX_LEASE_MS, 60 * 60 * 1000);
    assert.equal(context.LOCK_WAIT_MS, 10_000);
  });

  it('the call timeout outlasts the lock wait, so a busy script answers "busy" (certain) before the adapter gives up', () => {
    const { context } = loadDonationsScript();
    assert.equal(DEFAULT_TIMEOUT_MS, 25_000);
    assert.ok(DEFAULT_TIMEOUT_MS >= context.LOCK_WAIT_MS + 10_000, 'at least 10 s left for the Sheet read and write');
  });

  it('request ids are DR- plus 64 random bits, and never look like a work reference or a Gift Aid id', () => {
    assert.equal(REQUEST_ID_PREFIX, 'DR-');
    const ids = new Set(Array.from({ length: 1000 }, () => newRequestId()));
    assert.equal(ids.size, 1000, 'unique');
    for (const id of ids) {
      assert.match(id, /^DR-[0-9a-f]{16}$/);
      assert.doesNotMatch(id, /^(DW|GA)-/);
    }
    assert.equal(loadDonationsScript().context.REQUEST_ID_RE.test('GA-1a2b3c4d'), false, 'Donations.gs refuses Gift Aid ids');
  });

  it('an item holding the maximum 400 audit entries of the longest event still fits in MAX_ITEM_CHARS', async () => {
    const { script, ledger } = setup();
    const { context } = script;
    const longest = [...context.EVENTS].sort((a, b) => b.length - a.length)[0];
    const ref64 = `R${'x'.repeat(63)}`;
    const item = newWorkItem({ workRef: REF, amountPence: Number.MAX_SAFE_INTEGER, payloadRef: ref64, now: Date.UTC(2099, 11, 31) });
    item.payment = { state: 'capture-unknown', orderId: ref64, captureId: ref64 };
    for (const stage of ['recording', 'receipt']) {
      item[stage] = { state: 'uncertain', attempts: 9999, nextAttemptAt: item.createdAt, lastFailure: 'invalid-response', ref: ref64 };
    }
    item.audit = Array.from({ length: context.MAX_AUDIT }, () => ({ at: item.createdAt, event: longest, actor: 'system' }));
    assert.ok(JSON.stringify(item).length <= context.MAX_ITEM_CHARS);
    assert.equal((await ledger.create(item)).created, true);
  });

  it('a lease of exactly 1 hour is accepted; longer is refused (fails closed)', async () => {
    const { ledger } = setup();
    await ledger.create(newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW }));
    assert.deepEqual(await ledger.claim(REF, 'w1', 60 * 60 * 1000), { ok: true, leaseUntil: NOW + 60 * 60 * 1000 });
    await assert.rejects(ledger.claim(REF, 'w1', 60 * 60 * 1000 + 1), (err) => err.failure === 'rejected' && !err.uncertain);
  });
});

describe('Donations.gs: one clock for leases (T-103, #195)', () => {
  it('a claim that carries a time is refused and changes nothing, however it is signed', async () => {
    const { script, ledger } = setup();
    await ledger.create(newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW }));
    await ledger.claim(REF, 'w1', 1000);
    const before = JSON.stringify(script.sheets.Workflow.data);
    const stale = script.post(signedBody({ op: 'ledger.claim', workRef: REF, worker: 'w2', leaseMs: 1000, now: NOW + 60 * 60 * 1000 }, { ts: NOW }));
    assert.deepEqual(stale, { ok: false, error: 'bad-request' });
    assert.equal(JSON.stringify(script.sheets.Workflow.data), before);
  });

  it('a website clock that has drifted inside the signing window does not move a lease', async () => {
    for (const drift of [-4 * 60 * 1000, 4 * 60 * 1000]) {
      const { script, ledger } = setup();
      await ledger.create(newWorkItem({ workRef: REF, amountPence: 100, payloadRef: null, now: NOW }));
      const drifted = appsScriptLedger(LEDGER_ENV, script.fetch, { now: () => script.clock.now + drift }).ledger;
      assert.deepEqual(await drifted.claim(REF, 'w1', 1000), { ok: true, leaseUntil: NOW + 1000 });
      assert.deepEqual(await drifted.claim(REF, 'w2', 1000), { ok: false, reason: 'held' });
    }
  });
});

describe('Donations.gs generateSecret (T-103, #195)', () => {
  const run = (options) => {
    const script = loadDonationsScript({ secret: null, ...options });
    assert.equal(script.context.generateSecret(), undefined, 'nothing is returned');
    return script;
  };

  it('first run: saves a long random secret and shows it once; the log and the Sheet never hold it', () => {
    const { props, dialogs, logged, sheets } = run();
    assert.match(props.WEBHOOK_SECRET, /^[0-9a-f]{64}$/);
    assert.deepEqual(dialogs.map((d) => [d.text === props.WEBHOOK_SECRET, d.buttons]), [[true, 'OK']]);
    assert.deepEqual(logged, []);
    assert.deepEqual(sheets, {});
    assert.notEqual(run().props.WEBHOOK_SECRET, props.WEBHOOK_SECRET, 'a new one each time');
  });

  for (const answer of ['NO', 'CLOSE']) {
    it(`a secret exists and the answer is ${answer}: kept, and not shown`, () => {
      const { props, dialogs, logged } = run({ secret: LEDGER_SECRET, answer });
      assert.equal(props.WEBHOOK_SECRET, LEDGER_SECRET);
      assert.deepEqual(dialogs.map((d) => d.buttons), ['YES_NO']);
      assert.ok(!JSON.stringify([dialogs, logged]).includes(LEDGER_SECRET));
    });
  }

  it('a secret exists and the answer is Yes: replaced, only the new one is shown, and only the new one signs requests', () => {
    const script = run({ secret: LEDGER_SECRET, answer: 'YES' });
    const fresh = script.props.WEBHOOK_SECRET;
    assert.match(fresh, /^[0-9a-f]{64}$/);
    assert.deepEqual(script.dialogs.map((d) => d.buttons), ['YES_NO', 'OK']);
    assert.equal(script.dialogs[1].text, fresh);
    assert.ok(!JSON.stringify([script.dialogs, script.logged]).includes(LEDGER_SECRET));
    assert.deepEqual(script.logged, []);
    const get = { op: 'ledger.get', workRef: REF };
    assert.deepEqual(script.post(signedBody(get, { ts: script.clock.now })), { ok: false, error: 'bad-signature' });
    assert.equal(script.post(signedBody(get, { ts: script.clock.now, secret: fresh })).ok, true);
  });

  it('with no dialog available nothing is created or replaced', () => {
    for (const secret of [null, LEDGER_SECRET]) {
      const script = loadDonationsScript({ secret, answer: 'YES', ui: false });
      assert.throws(() => script.context.generateSecret());
      assert.equal(script.props.WEBHOOK_SECRET ?? null, secret);
      assert.deepEqual(script.logged, []);
    }
  });
});

// Independent QA finding on #168: stored rows are not trusted because they were valid when written. Every operation
// checks the stored item against the complete current schema (and the row's Lease cell) before returning or
// changing it, and answers the fixed "corrupt-row" otherwise, with nothing written. Synthetic data only.
describe('Donations.gs refuses corrupted stored rows before any write (#160, #168)', () => {
  const BROKEN = 'DW-00000000000000b2';
  const ITEM = 8;
  const LEASE = 7;
  const dueItem = (workRef, now) => {
    const item = newWorkItem({ workRef, amountPence: 100, payloadRef: null, now });
    item.payment.state = 'capture-unknown'; // due for reconciliation
    return item;
  };
  const storedJson = (mutate) => {
    const item = dueItem(BROKEN, NOW - 10);
    mutate(item);
    return JSON.stringify(item);
  };
  // Each case corrupts the BROKEN row in a different way, as a hand edit or an older schema could.
  const corruptions = {
    'unreadable JSON': (row) => (row[ITEM] = '{"hand edited'),
    'a missing required field': (row) => (row[ITEM] = storedJson((i) => delete i.payloadRemoved)),
    'an extra (personal) field': (row) => (row[ITEM] = storedJson((i) => (i.email = ['donor', 'example.org'].join('@')))),
    'an invalid payment state': (row) => (row[ITEM] = storedJson((i) => (i.payment.state = 'paid'))),
    'an invalid stage state': (row) => (row[ITEM] = storedJson((i) => (i.recording.state = 'lost'))),
    'an invalid version': (row) => (row[ITEM] = storedJson((i) => (i.version = 0))),
    'a version that differs from the Version cell': (row) => (row[ITEM] = storedJson((i) => (i.version = 7))),
    'a work reference that differs from its row': (row) => (row[ITEM] = storedJson((i) => (i.workRef = 'DW-00000000000000b9'))),
    'an audit event outside the allowlist': (row) => (row[ITEM] = storedJson((i) => i.audit.push({ at: 1, event: 'made-up', actor: 'system' }))),
    'a free-text resolution reason': (row) => (row[ITEM] = storedJson((i) => i.audit.push({ at: 1, event: 'stage-resolved-manually', actor: 'owner', reason: 'free text' }))),
    'a reason from the system actor': (row) => (row[ITEM] = storedJson((i) => i.audit.push({ at: 1, event: 'stage-resolved-manually', actor: 'system', reason: 'other' }))),
    'a reason on a non-resolution event': (row) => (row[ITEM] = storedJson((i) => i.audit.push({ at: 1, event: 'stage-failed', actor: 'owner', reason: 'other' }))),
    'an audit array over the maximum': (row) =>
      (row[ITEM] = storedJson((i) => (i.audit = Array.from({ length: 401 }, () => ({ at: 1, event: 'capture-requested', actor: 'system' }))))),
    'an unreadable Lease cell': (row) => (row[LEASE] = '{"worker":"w1"'),
    'a Lease cell with an extra field': (row) => (row[LEASE] = JSON.stringify({ worker: 'w1', until: NOW, note: 'x' })),
  };

  async function corrupted(corrupt) {
    const { script, ledger } = setup();
    await ledger.create(dueItem(BROKEN, NOW - 10));
    await ledger.create(dueItem(REF, NOW));
    corrupt(script.sheets.Workflow.data[1]);
    const before = script.sheets.Workflow.data.map((r) => [...r]);
    return { script, ledger, before };
  }
  const refused = (err) => {
    assert.ok(err instanceof DonationScriptError);
    assert.equal(err.failure, 'invalid-response');
    assert.equal(err.uncertain, false, 'checked before any write: nothing ran');
    assert.doesNotMatch(err.message, /DW-|hand edited|donor/);
    return true;
  };

  it('accepts the retry processor and owner-recovery audit entries from #169 (lookup failed, replay, resolution reason)', async () => {
    const { ledger } = setup();
    const { item } = await ledger.create(dueItem(REF, NOW));
    const next = {
      ...item,
      version: item.version + 1,
      audit: [
        ...item.audit,
        { at: NOW, event: 'stage-lookup-failed', actor: 'system' },
        { at: NOW, event: 'stage-replay-requested', actor: 'owner' },
        { at: NOW, event: 'stage-resolved-manually', actor: 'owner', reason: 'recorded-manually' },
        { at: NOW, event: 'stage-resolved-manually', actor: 'owner' },
      ],
    };
    assert.equal((await ledger.update(REF, item.version, next)).ok, true);
    const stored = await ledger.get(REF);
    assert.deepEqual(stored.audit.slice(-4).map((a) => a.reason ?? null), [null, null, 'recorded-manually', null]);
  });

  for (const [name, corrupt] of Object.entries(corruptions)) {
    it(`${name}: get, create, update, claim and release all refuse, and the row and lease are unchanged`, async () => {
      const { script, ledger, before } = await corrupted(corrupt);
      await assert.rejects(ledger.get(BROKEN), refused);
      await assert.rejects(ledger.create(dueItem(BROKEN, NOW - 10)), refused, 'a repeated create is not idempotent success');
      const next = { ...dueItem(BROKEN, NOW - 10), version: 2 };
      await assert.rejects(ledger.update(BROKEN, 1, next), refused);
      await assert.rejects(ledger.claim(BROKEN, 'w2', 1000), refused, 'no lease on a corrupt row');
      await assert.rejects(ledger.release(BROKEN, 'w1'), refused);
      assert.deepEqual(script.sheets.Workflow.data, before, 'no partial write: row and lease cells unchanged');
      // due stays consistent with the docs: the corrupt row is skipped and left in place; the valid one is listed.
      assert.deepEqual((await ledger.due(NOW + 1, 50)).map((i) => i.workRef), [REF]);
      assert.equal(ledger.unreadable, 1, 'counted for an alert (T-100)');
      assert.deepEqual(script.sheets.Workflow.data, before);
    });
  }

  it('due counts unreadable rows afresh each time and says nothing else about them (T-100)', async () => {
    const { script, ledger } = await corrupted(corruptions['an extra (personal) field']);
    const answer = script.post(signedBody({ op: 'ledger.due', now: NOW + 1, limit: 50, start: 0 }, { ts: NOW }));
    assert.deepEqual(Object.keys(answer.result).sort(), ['items', 'unreadable']);
    assert.doesNotMatch(JSON.stringify(answer), new RegExp(BROKEN));
    await ledger.due(NOW + 1, 50);
    script.sheets.Workflow.data.splice(1, 1);
    await ledger.due(NOW + 1, 50);
    assert.equal(ledger.unreadable, 0);
  });

  it('answers the fixed "corrupt-row" and echoes no row contents', async () => {
    const { script } = await corrupted(corruptions['an extra (personal) field']);
    const answer = script.post(signedBody({ op: 'ledger.get', workRef: BROKEN }, { ts: NOW }));
    assert.deepEqual(answer, { ok: false, error: 'corrupt-row' });
  });

  it('the adapter maps "corrupt-row" to a fixed, certain failure with no body', async () => {
    const fetch = async () => ({ ok: true, status: 200, text: async () => '{"ok":false,"error":"corrupt-row"}' });
    const ledger = new AppsScriptLedger(donationScriptCaller(LEDGER_ENV, fetch, { now: () => NOW }));
    await assert.rejects(ledger.get(REF), refused);
  });

  it('valid rows still work, including a held lease, after the checks', async () => {
    const { ledger } = setup();
    await ledger.create(dueItem(REF, NOW));
    assert.equal((await ledger.claim(REF, 'w1', 1000)).ok, true);
    assert.deepEqual(await ledger.claim(REF, 'w2', 1000), { ok: false, reason: 'held' });
    const res = await recordEvent(ledger, REF, { type: 'capture-verified', captureId: 'SYNTH0CAPTURE01', amountPence: 100, currency: 'GBP' }, NOW + 1);
    assert.equal(res.ok, true);
    assert.equal((await ledger.get(REF)).version, 2);
  });
});
