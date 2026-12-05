// T-045: the server-side Turnstile check (lib/contact/turnstile.ts) used by the contact and Gift Aid functions.
// Responses follow Cloudflare's documented siteverify format and error codes (read 2026-12-05):
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_TOKEN_LENGTH, TURNSTILE_VERIFY_URL, turnstileToken, verifyTurnstile } from '../../lib/contact/turnstile.ts';

/** A fake Cloudflare that answers with the given replies in order (an Error means "network failure"). */
function cloudflare(...replies) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, params: new URLSearchParams(init.body) });
    const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
    if (reply instanceof Error) throw reply;
    const { status = 200, ...body } = reply;
    return { ok: status < 400, status, json: async () => body };
  };
  return Object.assign(fn, { calls });
}
const check = (fetch, opts) => verifyTurnstile('secret-value', 'token-value', fetch, { idempotencyKey: 'key-1', ...opts });

describe('verifyTurnstile (T-045)', () => {
  it('passes a token Cloudflare accepts, sending secret, token and idempotency key but never the visitor IP', async () => {
    const cf = cloudflare({ success: true, action: 'contact' });
    assert.deepEqual(await check(cf, { action: 'contact' }), { outcome: 'passed', reason: 'ok' });
    assert.equal(cf.calls.length, 1);
    assert.equal(cf.calls[0].url, TURNSTILE_VERIFY_URL);
    assert.equal(cf.calls[0].params.get('secret'), 'secret-value');
    assert.equal(cf.calls[0].params.get('response'), 'token-value');
    assert.equal(cf.calls[0].params.get('idempotency_key'), 'key-1');
    assert.equal(cf.calls[0].params.get('remoteip'), null);
  });

  it('rejects a missing or over-long token without calling Cloudflare', async () => {
    const cf = cloudflare({ success: true });
    assert.deepEqual(await verifyTurnstile('secret-value', '', cf), { outcome: 'rejected', reason: 'missing-input-response' });
    assert.deepEqual(await verifyTurnstile('secret-value', 'x'.repeat(MAX_TOKEN_LENGTH + 1), cf), { outcome: 'rejected', reason: 'missing-input-response' });
    assert.equal(cf.calls.length, 0);
  });

  it('rejects invalid, malformed, expired and reused tokens with a fixed reason', async () => {
    for (const code of ['invalid-input-response', 'timeout-or-duplicate', 'missing-input-response', 'bad-request']) {
      assert.deepEqual(await check(cloudflare({ success: false, 'error-codes': [code] })), { outcome: 'rejected', reason: code });
    }
    assert.deepEqual(await check(cloudflare({ success: false, 'error-codes': ['something-new'] })), { outcome: 'rejected', reason: 'not-accepted' });
    assert.deepEqual(await check(cloudflare({ unexpected: 'shape' })), { outcome: 'rejected', reason: 'not-accepted' });
  });

  it("rejects a token made for another form, and accepts a reply with no action (Cloudflare's test keys)", async () => {
    assert.deepEqual(await check(cloudflare({ success: true, action: 'gift-aid' }), { action: 'contact' }), { outcome: 'rejected', reason: 'wrong-action' });
    assert.deepEqual(await check(cloudflare({ success: true }), { action: 'contact' }), { outcome: 'passed', reason: 'ok' });
  });

  it('retries once, with the same idempotency key, when Cloudflare fails, and passes if the retry succeeds', async () => {
    const cf = cloudflare({ status: 502 }, { success: true });
    assert.deepEqual(await check(cf), { outcome: 'passed', reason: 'ok' });
    assert.equal(cf.calls.length, 2);
    assert.deepEqual(cf.calls.map((c) => c.params.get('idempotency_key')), ['key-1', 'key-1']);
  });

  it('reports Cloudflare as unavailable (not the visitor\'s fault) when it is unreachable or keeps failing', async () => {
    assert.deepEqual(await check(cloudflare(new Error('network down'))), { outcome: 'unavailable', reason: 'unreachable' });
    assert.deepEqual(await check(cloudflare({ status: 503 })), { outcome: 'unavailable', reason: 'http-503' });
    const internal = cloudflare({ success: false, 'error-codes': ['internal-error'] });
    assert.deepEqual(await check(internal), { outcome: 'unavailable', reason: 'internal-error' });
    assert.equal(internal.calls.length, 2, 'retried once');
  });

  it('reports a missing or wrong secret key as a configuration problem', async () => {
    const cf = cloudflare({ success: true });
    assert.deepEqual(await verifyTurnstile('', 'token-value', cf), { outcome: 'misconfigured', reason: 'missing-input-secret' });
    assert.equal(cf.calls.length, 0);
    assert.deepEqual(await check(cloudflare({ success: false, 'error-codes': ['invalid-input-secret'] })), { outcome: 'misconfigured', reason: 'invalid-input-secret' });
  });

  it('never puts the token or secret in its result', async () => {
    const results = await Promise.all([
      check(cloudflare({ success: true })),
      check(cloudflare({ success: false, 'error-codes': ['timeout-or-duplicate'] })),
      check(cloudflare(new Error('token-value secret-value'))),
    ]);
    for (const r of results) assert.ok(!/token-value|secret-value/.test(JSON.stringify(r)));
  });
});

describe('turnstileToken', () => {
  it('reads only a string token of a sensible length', () => {
    assert.equal(turnstileToken({ turnstileToken: 'abc' }), 'abc');
    for (const input of [null, {}, { turnstileToken: 7 }, { turnstileToken: '' }, { turnstileToken: 'x'.repeat(MAX_TOKEN_LENGTH + 1) }]) {
      assert.equal(turnstileToken(input), null);
    }
  });
});
