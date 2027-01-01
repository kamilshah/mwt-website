// T-105 (#197, REQ-PAY-001): the basket page gets PayPal's public client ID only when online payment is on and PayPal's
// settings are valid. Synthetic settings only; no network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleConfig, onRequestGet } from '../../functions/api/donate/config.ts';
import { CLIENT_SECRET, ENV, captureLogs } from '../helpers/fake-paypal.mjs';

async function ask(env, on) {
  const { result, lines } = await captureLogs(() => handleConfig(env, on));
  const text = await result.text();
  for (const t of [text, ...lines]) {
    assert.ok(!t.includes(CLIENT_SECRET), 'never the secret');
    assert.ok(!t.includes(ENV.PAYPAL_WEBHOOK_ID), 'never the webhook ID');
  }
  for (const line of lines) assert.ok(!line.includes(ENV.PAYPAL_CLIENT_ID), 'no setting in the log');
  return { status: result.status, body: JSON.parse(text), cache: result.headers.get('cache-control') };
}

describe('GET /api/donate/config (T-105)', () => {
  it('returns the client ID and nothing else, never cached', async () => {
    assert.deepEqual(await ask(ENV, true), { status: 200, body: { ok: true, clientId: ENV.PAYPAL_CLIENT_ID }, cache: 'no-store' });
  });

  it('says that Apple Pay is on only when its switch is exactly "on" (T-133)', async () => {
    for (const PAYPAL_APPLE_PAY of [undefined, '', 'true', 'On', 'off', 'on'])
      assert.deepEqual((await ask({ ...ENV, PAYPAL_APPLE_PAY }, true)).body, { ok: true, clientId: ENV.PAYPAL_CLIENT_ID, ...(PAYPAL_APPLE_PAY === 'on' && { applePay: true }) });
    assert.equal((await ask({ ...ENV, PAYPAL_APPLE_PAY: 'on' }, false)).status, 503);
  });

  it('gives out a live client ID only when both live settings are right', async () => {
    const values = [undefined, '', 'sandbox', 'live', 'Live', 'true', 'TRUE', 'false'];
    for (const PAYPAL_MODE of values) {
      for (const PAYPAL_LIVE_APPROVED of values) {
        const sandbox = [undefined, '', 'sandbox'].includes(PAYPAL_MODE) && [undefined, '', 'false'].includes(PAYPAL_LIVE_APPROVED);
        const live = PAYPAL_MODE === 'live' && PAYPAL_LIVE_APPROVED === 'true';
        const { status } = await ask({ ...ENV, PAYPAL_MODE, PAYPAL_LIVE_APPROVED }, true);
        assert.equal(status, sandbox || live ? 200 : 503, `${PAYPAL_MODE} ${PAYPAL_LIVE_APPROVED}`);
      }
    }
  });

  it('refuses while online payment is off, and when a setting is missing or malformed', async () => {
    assert.equal((await ask(ENV, false)).status, 503);
    assert.equal((await ask({ ...ENV, PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' }, false)).status, 503);
    for (const over of [{ PAYPAL_CLIENT_ID: '' }, { PAYPAL_CLIENT_SECRET: undefined }, { PAYPAL_CLIENT_ID: 'id&components=x' }]) {
      const { status, body } = await ask({ ...ENV, ...over }, true);
      assert.deepEqual([status, body.code, 'clientId' in body], [503, 'unavailable', false]);
    }
  });

  it('in the repository as it is today, answers with sandbox settings and refuses without any, as previews and the live site have none (T-109)', async () => {
    const request = new Request('https://mwt-website-test.pages.dev/api/donate/config');
    assert.equal((await captureLogs(() => onRequestGet({ request, env: ENV }))).result.status, 200);
    assert.equal((await captureLogs(() => onRequestGet({ request, env: {} }))).result.status, 503);
  });
});
