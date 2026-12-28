// T-087: an in-memory stand-in for the PayPal REST API (and Cloudflare Turnstile) for the donation tests.
// No network: it is passed to the handlers as their fetch. Synthetic values only (no real credentials).

export const SANDBOX = 'https://api-m.sandbox.paypal.com';
export const ACCESS_TOKEN = ['tok', 'SYNTHETIC', 'access'].join('-');
export const CLIENT_SECRET = ['secret', 'SYNTHETIC', 'client'].join('-');
export const ENV = {
  PAYPAL_CLIENT_ID: 'client-SYNTHETIC',
  PAYPAL_CLIENT_SECRET: CLIENT_SECRET,
  PAYPAL_WEBHOOK_ID: 'WH-SYNTHETIC',
  TURNSTILE_SECRET_KEY: 'ts-secret',
};

const money = (pence) => ({ currency_code: 'GBP', value: `${Math.floor(pence / 100)}.${String(pence % 100).padStart(2, '0')}` });
const toPence = (value) => Math.round(Number(value) * 100);

function abortError() {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
}

/**
 * capture: 'complete' | 'timeout-after-capture' | 'timeout-before-capture' | 'decline' | 'pending' | 'malformed' |
 *          (order) => response body, to tamper with the representation.
 */
export function fakePayPal({ capture = 'complete', create = 'ok', verify = 'SUCCESS', turnstile = true } = {}) {
  const calls = [];
  const orders = new Map();
  const createdByRequestId = new Map();
  let nextId = 1;
  const state = { capture, create, verify, turnstile };

  const representation = (o) => {
    const unit = { reference_id: o.workRef, custom_id: o.workRef, amount: money(o.amountPence) };
    if (o.capture) {
      unit.payments = {
        captures: [
          {
            id: o.capture.id,
            status: o.capture.status,
            amount: money(o.amountPence),
            custom_id: o.workRef,
            seller_receivable_breakdown: { gross_amount: money(o.amountPence), paypal_fee: money(34), net_amount: money(o.amountPence - 34) },
          },
        ],
      };
    }
    return { id: o.id, status: o.status, purchase_units: [unit] };
  };

  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

  async function fetchImpl(url, init = {}) {
    const headers = init.headers ?? {};
    const call = { url, method: init.method, headers, body: init.body };
    calls.push(call);
    if (url.startsWith('https://challenges.cloudflare.com/')) return reply(200, state.turnstile ? { success: true, action: 'donate' } : { success: false, 'error-codes': ['invalid-input-response'] });
    if (!url.startsWith(SANDBOX) && !url.startsWith('https://api-m.paypal.com')) throw new Error(`unexpected URL ${url}`);
    const path = url.slice(url.indexOf('/', 'https://'.length));
    if (path === '/v1/oauth2/token') return reply(200, { access_token: ACCESS_TOKEN, token_type: 'Bearer', expires_in: 3600 });
    if (headers.Authorization !== `Bearer ${ACCESS_TOKEN}`) return reply(401, { error: 'invalid_token' });

    if (path === '/v2/checkout/orders' && init.method === 'POST') {
      if (state.create === 'timeout') throw abortError();
      if (state.create === 'reject') return reply(422, { name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'SECRET-DETAIL-BODY' }] });
      if (state.create === 'unavailable') return reply(503, {});
      if (state.create === 'malformed') return reply(201, { nonsense: true });
      const rid = headers['PayPal-Request-Id'];
      if (createdByRequestId.has(rid)) return reply(201, { id: createdByRequestId.get(rid), status: 'CREATED' });
      const parsed = JSON.parse(init.body);
      const unit = parsed.purchase_units[0];
      const id = `5O${String(nextId++).padStart(15, '0')}`;
      orders.set(id, { id, status: 'CREATED', workRef: unit.custom_id, amountPence: toPence(unit.amount.value), capture: null, body: parsed });
      createdByRequestId.set(rid, id);
      if (state.create === 'timeout-after-create') throw abortError();
      return reply(201, { id, status: 'CREATED' });
    }
    const m = /^\/v2\/checkout\/orders\/([A-Z0-9]+)(\/capture)?$/.exec(path);
    if (m) {
      const o = orders.get(m[1]);
      if (!o) return reply(404, { name: 'RESOURCE_NOT_FOUND' });
      if (!m[2]) return reply(200, representation(o));
      // capture
      if (o.capture) return reply(422, { name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] });
      if (o.status !== 'APPROVED') return reply(422, { name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_NOT_APPROVED' }] });
      const c = state.capture;
      if (c === 'timeout-before-capture') throw abortError();
      if (c === 'decline') return reply(422, { name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'INSTRUMENT_DECLINED' }] });
      if (c === 'malformed') {
        o.status = 'COMPLETED';
        o.capture = { id: 'SYNTH0CAPTURE01', status: 'COMPLETED' };
        return reply(201, '"not an object"');
      }
      o.capture = { id: `CAP${o.id.slice(2)}`, status: c === 'pending' ? 'PENDING' : 'COMPLETED' };
      o.status = 'COMPLETED';
      if (c === 'timeout-after-capture') throw abortError();
      const body = representation(o);
      return reply(201, typeof c === 'function' ? c(body) : body);
    }
    if (path === '/v1/notifications/verify-webhook-signature') {
      JSON.parse(init.body); // the handler must send valid JSON
      return reply(200, { verification_status: state.verify });
    }
    return reply(404, {});
  }

  return {
    fetch: fetchImpl,
    calls,
    orders,
    state,
    approve(id) {
      orders.get(id).status = 'APPROVED';
    },
    captureCalls: () => calls.filter((c) => c.url.endsWith('/capture')),
    createCalls: () => calls.filter((c) => c.url.endsWith('/v2/checkout/orders') && c.method === 'POST'),
  };
}

/** Collects console.error lines while `fn` runs. */
export async function captureLogs(fn) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => {
    const line = args.join(' ');
    // Node prints its own notices about modules the same way; they aren't the site's logs.
    if (!/^\(node:\d+\) /.test(line)) lines.push(line);
  };
  try {
    return { result: await fn(), lines };
  } finally {
    console.error = original;
  }
}
