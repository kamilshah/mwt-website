// T-087 (#161, #129): the PayPal REST client. Environment selection fails closed (sandbox by default; live only
// with PAYPAL_MODE=live AND the owner's PAYPAL_LIVE_APPROVED=true; anything else calls nothing), idempotency
// headers come from the work reference, failures are fixed categories, and nothing secret is returned.
// Mocked fetch only: no network, no real credentials.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pricedFixture } from '../helpers/donation-fixtures.mjs';
import { ACCESS_TOKEN, CLIENT_SECRET, ENV, SANDBOX, fakePayPal } from '../helpers/fake-paypal.mjs';
import { CONTRIBUTION_ITEM_NAME, LIVE_BASE_URL, SANDBOX_BASE_URL, createPayPalClient, orderBody, paypalConfig } from '../../lib/paypal/client.ts';
import { assessCapture } from '../../lib/paypal/verify.ts';
import { paypalRequestId } from '../../lib/donation/workflow.ts';
import { readReturn } from '../../lib/donation/paypalReturn.ts';

const SITE = 'https://mwt-website-test.pages.dev';

const WORK_REF = 'DW-0123456789abcdef';
const CREDENTIALS = { PAYPAL_CLIENT_ID: ENV.PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET: ENV.PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID: ENV.PAYPAL_WEBHOOK_ID };
const refuseNetwork = async () => {
  throw new Error('no network call may be made');
};

describe('PayPal environment selection fails closed (#129)', () => {
  const cases = [
    [{}, { ok: true, mode: 'sandbox', baseUrl: SANDBOX_BASE_URL }],
    [{ PAYPAL_MODE: 'sandbox' }, { ok: true, mode: 'sandbox', baseUrl: SANDBOX_BASE_URL }],
    [{ PAYPAL_MODE: 'live' }, { ok: false, failure: 'misconfigured', reason: 'mode' }],
    [{ PAYPAL_LIVE_APPROVED: 'true' }, { ok: false, failure: 'misconfigured', reason: 'mode' }],
    [{ PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' }, { ok: true, mode: 'live', baseUrl: LIVE_BASE_URL }],
    [{ PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'false' }, { ok: false, failure: 'misconfigured', reason: 'mode' }],
    [{ PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'TRUE' }, { ok: false, failure: 'misconfigured', reason: 'mode' }],
    [{ PAYPAL_MODE: 'production', PAYPAL_LIVE_APPROVED: 'true' }, { ok: false, failure: 'misconfigured', reason: 'mode' }],
    [{ PAYPAL_MODE: 'Live' }, { ok: false, failure: 'misconfigured', reason: 'mode' }],
  ];
  for (const [flags, expected] of cases) {
    it(`${JSON.stringify(flags)} → ${expected.ok ? expected.mode : 'refused'}`, () => {
      assert.deepEqual(paypalConfig({ ...CREDENTIALS, ...flags }), expected);
    });
  }

  it('refuses without credentials, whatever the mode', () => {
    for (const missing of ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET']) {
      assert.deepEqual(paypalConfig({ ...CREDENTIALS, [missing]: '' }), { ok: false, failure: 'misconfigured', reason: 'credentials' });
      assert.deepEqual(paypalConfig({ ...CREDENTIALS, [missing]: undefined, PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' }), {
        ok: false,
        failure: 'misconfigured',
        reason: 'credentials',
      });
    }
  });

  it('a refused configuration makes no call to PayPal at all', () => {
    assert.deepEqual(createPayPalClient({ ...CREDENTIALS, PAYPAL_MODE: 'live' }, refuseNetwork), { ok: false, failure: 'misconfigured' });
    assert.deepEqual(createPayPalClient({}, refuseNetwork), { ok: false, failure: 'misconfigured' });
  });

  it('live mode calls only the live host, and the sandbox only the sandbox host', async () => {
    for (const [flags, host] of [
      [{}, SANDBOX_BASE_URL],
      [{ PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' }, LIVE_BASE_URL],
    ]) {
      const urls = [];
      const fetchImpl = async (url) => {
        urls.push(url);
        return { ok: true, status: 200, json: async () => ({ access_token: ACCESS_TOKEN, id: 'ORDER1', status: 'APPROVED' }) };
      };
      const client = createPayPalClient({ ...CREDENTIALS, ...flags }, fetchImpl);
      await client.value.getOrder('ORDER1');
      assert.ok(urls.length === 2 && urls.every((u) => u.startsWith(`${host}/`)), urls.join());
    }
  });

  it('refuses a credential for the other mode, in both directions, and never falls back to the other host', async () => {
    for (const [flags, host] of [
      [{}, SANDBOX_BASE_URL], // live credentials while in sandbox mode
      [{ PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' }, LIVE_BASE_URL], // sandbox credentials in live mode
    ]) {
      const urls = [];
      const fetchImpl = async (url) => {
        urls.push(url);
        return { ok: false, status: 401, json: async () => ({ error: 'invalid_client' }) }; // PayPal's answer to the wrong app
      };
      const client = createPayPalClient({ ...CREDENTIALS, ...flags }, fetchImpl).value;
      assert.deepEqual(await client.createOrder(WORK_REF, pricedFixture(), SITE), { ok: false, failure: 'misconfigured' });
      assert.deepEqual(await client.captureOrder(WORK_REF, 'ORDER1'), { ok: false, failure: 'misconfigured' });
      assert.ok(urls.length > 0 && urls.every((u) => u === `${host}/v1/oauth2/token`), urls.join());
    }
  });
});

describe('PayPal client calls', () => {
  it('creates a GBP CAPTURE order with one item per fund plus the contribution, custom_id and PayPal-Request-Id', async () => {
    const pp = fakePayPal();
    const client = createPayPalClient(CREDENTIALS, pp.fetch).value;
    const order = pricedFixture();
    const r = await client.createOrder(WORK_REF, order, SITE);
    assert.equal(r.ok, true);
    const [call] = pp.createCalls();
    assert.equal(call.headers['PayPal-Request-Id'], paypalRequestId(WORK_REF, 'create'));
    const body = JSON.parse(call.body);
    assert.deepEqual(body, orderBody(WORK_REF, order, SITE));
    assert.equal(body.intent, 'CAPTURE');
    const unit = body.purchase_units[0];
    assert.equal(body.purchase_units.length, 1);
    assert.equal(unit.custom_id, WORK_REF);
    assert.equal(unit.invoice_id, WORK_REF, 'the donor sees the donation reference in PayPal (T-125)');
    assert.deepEqual(unit.amount, { currency_code: 'GBP', value: '35.70', breakdown: { item_total: { currency_code: 'GBP', value: '35.70' } } });
    assert.deepEqual(
      unit.items.map((i) => [i.name, i.sku, i.unit_amount.value, i.unit_amount.currency_code, i.quantity]),
      [
        ['Fund A', 'SYN-A', '25.00', 'GBP', '1'],
        ['Fund B', 'SYN-B', '10.00', 'GBP', '1'],
        [CONTRIBUTION_ITEM_NAME, 'CONTRIBUTION', '0.70', 'GBP', '1'],
      ],
    );
    assert.doesNotMatch(JSON.stringify(body), /paypal fee|processing fee/i, 'the contribution is never described as PayPal’s fee');
    // Token request: client credentials with Basic auth; the token is used as Bearer.
    const tokenCall = pp.calls.find((c) => c.url === `${SANDBOX}/v1/oauth2/token`);
    assert.equal(tokenCall.body, 'grant_type=client_credentials');
    assert.match(tokenCall.headers.Authorization, /^Basic /);
    assert.equal(call.headers.Authorization, `Bearer ${ACCESS_TOKEN}`);
  });

  it('tells PayPal that there is no delivery address (T-122, #267) and where to send the donor back to (T-134), in the one place PayPal reads it', () => {
    const body = orderBody(WORK_REF, pricedFixture(), SITE);
    const back = (what) => `${SITE}/donate/basket/?paypal=${what}&donation=${WORK_REF}`;
    assert.deepEqual(body.payment_source, { paypal: { experience_context: { shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW', return_url: back('approved'), cancel_url: back('cancelled') } } });
    for (const what of ['approved', 'cancelled']) assert.deepEqual(readReturn(new URL(`${back(what)}&token=ORDER1&PayerID=P1`).search), { what, workRef: WORK_REF });
    for (const bad of ['', '?paypal=approved', `?donation=${WORK_REF}`, `?paypal=paid&donation=${WORK_REF}`, '?paypal=approved&donation=free+text']) assert.equal(readReturn(bad), null);
    assert.ok(!('application_context' in body), 'PayPal refuses an order that sets it in both places');
    assert.ok(!('shipping' in body.purchase_units[0]));
  });

  it('sends the donor to PayPal’s page for the mode in use, and never mixes them (T-134)', () => {
    const page = (env) => createPayPalClient({ ...CREDENTIALS, ...env }, fakePayPal().fetch).value.approvalUrl('ORDER1');
    assert.equal(page({}), 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1');
    assert.equal(page({ PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' }), 'https://www.paypal.com/checkoutnow?token=ORDER1');
  });

  it('omits the contribution line when the donor unticked it', () => {
    const body = orderBody(WORK_REF, pricedFixture({ contribution: false }), SITE);
    assert.deepEqual(body.purchase_units[0].items.map((i) => i.sku), ['SYN-A', 'SYN-B']);
    assert.equal(body.purchase_units[0].amount.value, '35.00');
  });

  it('captures with the capture PayPal-Request-Id and Prefer: return=representation', async () => {
    const pp = fakePayPal();
    const client = createPayPalClient(CREDENTIALS, pp.fetch).value;
    const { value } = await client.createOrder(WORK_REF, pricedFixture(), SITE);
    pp.approve(value.orderId);
    const r = await client.captureOrder(WORK_REF, value.orderId);
    assert.equal(r.ok, true);
    const [call] = pp.captureCalls();
    assert.equal(call.headers['PayPal-Request-Id'], paypalRequestId(WORK_REF, 'capture'));
    assert.equal(call.headers.Prefer, 'return=representation');
  });

  it('maps failures to fixed categories and never returns PayPal bodies, tokens or credentials', async () => {
    const statuses = [
      [400, 'rejected'],
      [401, 'misconfigured'],
      [403, 'misconfigured'],
      [404, 'rejected', true],
      [422, 'rejected'],
      [429, 'unavailable'],
      [500, 'unavailable'],
      [503, 'unavailable'],
    ];
    for (const [status, failure, notFound] of statuses) {
      let n = 0;
      const fetchImpl = async () =>
        n++ === 0
          ? { ok: true, status: 200, json: async () => ({ access_token: ACCESS_TOKEN }) }
          : { ok: false, status, json: async () => ({ message: 'SECRET-DETAIL-BODY' }) };
      const r = await createPayPalClient(CREDENTIALS, fetchImpl).value.getOrder('ORDER1');
      assert.deepEqual(r, { ok: false, failure, ...(notFound && { notFound }) }, String(status));
    }
    const timeout = async () => {
      const e = new Error('x');
      e.name = 'TimeoutError';
      throw e;
    };
    assert.deepEqual(await createPayPalClient(CREDENTIALS, timeout).value.getOrder('ORDER1'), { ok: false, failure: 'timeout' });
    const down = async () => {
      throw new TypeError('network down');
    };
    assert.deepEqual(await createPayPalClient(CREDENTIALS, down).value.getOrder('ORDER1'), { ok: false, failure: 'unavailable' });
    const garbage = async () => ({ ok: true, status: 200, json: async () => JSON.parse('{oops') });
    assert.deepEqual(await createPayPalClient(CREDENTIALS, garbage).value.getOrder('ORDER1'), { ok: false, failure: 'invalid-response' });
    const noToken = async () => ({ ok: true, status: 200, json: async () => ({}) });
    assert.deepEqual(await createPayPalClient(CREDENTIALS, noToken).value.getOrder('ORDER1'), { ok: false, failure: 'invalid-response' });
  });

  it('says that PayPal has no such order only when PayPal answered so about the order itself (T-099)', async () => {
    const missing = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const withToken = async (url) => (url.includes('oauth2') ? { ok: true, status: 200, json: async () => ({ access_token: ACCESS_TOKEN }) } : missing());
    const rejected = { ok: false, failure: 'rejected' };
    assert.deepEqual(await createPayPalClient(CREDENTIALS, withToken).value.getOrder('ORDER1'), { ...rejected, notFound: true });
    assert.deepEqual(await createPayPalClient(CREDENTIALS, missing).value.getOrder('ORDER1'), rejected, 'no token');
    assert.deepEqual(await createPayPalClient(CREDENTIALS, withToken).value.captureOrder('DW-0000000000000001', 'ORDER1'), rejected);
  });

  it('times out a call that never answers', async () => {
    const hang = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
    const r = await createPayPalClient(CREDENTIALS, hang, { timeoutMs: 5 }).value.getOrder('ORDER1');
    assert.deepEqual(r, { ok: false, failure: 'timeout' });
  });

  it('client values never expose the credentials', () => {
    const client = createPayPalClient(CREDENTIALS, refuseNetwork);
    const text = JSON.stringify(client) + Object.keys(client.value).join();
    assert.doesNotMatch(text, new RegExp(CLIENT_SECRET));
  });

  it('verifies webhooks by sending the event byte for byte with the configured webhook id', async () => {
    const pp = fakePayPal();
    const client = createPayPalClient(CREDENTIALS, pp.fetch).value;
    const raw = '{"id":"WH-EVT-1",  "event_type":"PAYMENT.CAPTURE.COMPLETED","resource":{"amount":{"value":"1.50"}}}';
    const headers = { authAlgo: 'SHA256withRSA', certUrl: 'https://api.sandbox.paypal.com/cert', transmissionId: 't1', transmissionSig: 'sig', transmissionTime: '2026-12-06T00:00:00Z' };
    assert.deepEqual(await client.verifyWebhook(headers, raw), { ok: true, value: true });
    const call = pp.calls.find((c) => c.url.endsWith('/v1/notifications/verify-webhook-signature'));
    assert.ok(call.body.endsWith(`"webhook_event":${raw}}`));
    assert.equal(JSON.parse(call.body).webhook_id, CREDENTIALS.PAYPAL_WEBHOOK_ID);
    pp.state.verify = 'FAILURE';
    assert.deepEqual(await client.verifyWebhook(headers, raw), { ok: true, value: false });
    const noId = createPayPalClient({ ...CREDENTIALS, PAYPAL_WEBHOOK_ID: '' }, refuseNetwork).value;
    assert.deepEqual(await noId.verifyWebhook(headers, raw), { ok: false, failure: 'misconfigured' });
  });
});

describe('capture verification (assessCapture)', () => {
  const expected = { orderId: 'ORDER1', workRef: WORK_REF, amountPence: 3570 };
  const completed = (over = {}, captureOver = {}) => ({
    id: 'ORDER1',
    status: 'COMPLETED',
    purchase_units: [
      {
        custom_id: WORK_REF,
        payments: {
          captures: [
            {
              id: 'SYNTH0CAPTURE01',
              status: 'COMPLETED',
              amount: { currency_code: 'GBP', value: '35.70' },
              custom_id: WORK_REF,
              seller_receivable_breakdown: { paypal_fee: { currency_code: 'GBP', value: '0.70' } },
              ...captureOver,
            },
          ],
        },
      },
    ],
    ...over,
  });

  it('paid only when status, amount, currency, custom_id and order all match; keeps the actual PayPal fee', () => {
    assert.deepEqual(assessCapture(completed(), expected), { outcome: 'paid', captureId: 'SYNTH0CAPTURE01', amountPence: 3570, currency: 'GBP', paypalFeePence: 70 });
  });

  it('anything else is not paid', () => {
    const notPaid = [
      [completed({ id: 'ORDER2' }), 'mismatch'],
      [completed({}, { amount: { currency_code: 'GBP', value: '35.69' } }), 'mismatch'],
      [completed({}, { amount: { currency_code: 'GBP', value: '1.00' } }), 'mismatch'],
      [completed({}, { amount: { currency_code: 'USD', value: '35.70' } }), 'mismatch'],
      [completed({}, { custom_id: 'DW-ffffffffffffffff' }), 'mismatch'],
      [completed({ status: 'APPROVED' }), 'mismatch'],
      [completed({}, { status: 'PENDING' }), 'pending'],
      [completed({}, { status: 'DECLINED' }), 'failed'],
      [completed({}, { status: 'REFUNDED' }), 'mismatch'],
      [completed({}, { id: 'CAP-1' }), 'mismatch'], // an id the workflow could not store
      [completed({}, { id: '4111111111111111' }), 'mismatch'], // digits only: never stored
      [{ id: 'ORDER1', status: 'APPROVED', purchase_units: [{ custom_id: WORK_REF }] }, 'approved'],
      [{ id: 'ORDER1', status: 'PAYER_ACTION_REQUIRED', purchase_units: [{ custom_id: WORK_REF }] }, 'not-approved'],
      [{ id: 'ORDER1', status: 'VOIDED', purchase_units: [{ custom_id: WORK_REF }] }, 'failed'],
      [{ id: 'ORDER1', status: 'COMPLETED' }, 'invalid'],
      ['COMPLETED', 'invalid'],
      [null, 'invalid'],
    ];
    for (const [order, outcome] of notPaid) assert.equal(assessCapture(order, expected).outcome, outcome, JSON.stringify(order));
    const two = completed();
    two.purchase_units[0].payments.captures.push({ ...two.purchase_units[0].payments.captures[0], id: 'SYNTH0CAPTURE02' });
    assert.equal(assessCapture(two, expected).outcome, 'mismatch', 'two captures for one order');
    const unitRef = completed();
    unitRef.purchase_units[0].custom_id = 'DW-ffffffffffffffff';
    assert.equal(assessCapture(unitRef, expected).outcome, 'mismatch');
  });
});
