// T-133 (REQ-PAY-001): Apple's domain check file, passed on from PayPal. Synthetic values; no network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ASSOCIATION_FILES, handleAssociation } from '../../functions/.well-known/apple-developer-merchantid-domain-association.ts';
import { ENV, captureLogs } from '../helpers/fake-paypal.mjs';

const ON = { ...ENV, PAYPAL_APPLE_PAY: 'on' };
async function ask(env, answer = () => new Response('7B227073')) {
  const asked = [];
  const { result } = await captureLogs(() => handleAssociation(env, async (url) => (asked.push(url), answer())));
  return { status: result.status, type: result.headers.get('content-type'), body: await result.text(), asked };
}

describe('Apple Pay domain file (T-133)', () => {
  it('passes on PayPal’s file for the mode the site is in, as a binary file', async () => {
    assert.deepEqual(await ask(ON), { status: 200, type: 'application/octet-stream', body: '7B227073', asked: [ASSOCIATION_FILES.sandbox] });
    assert.deepEqual((await ask({ ...ON, PAYPAL_MODE: 'live', PAYPAL_LIVE_APPROVED: 'true' })).asked, [ASSOCIATION_FILES.live]);
  });

  it('is not there, and asks PayPal nothing, unless Apple Pay is on and PayPal is set up', async () => {
    for (const env of [ENV, {}, { ...ENV, PAYPAL_APPLE_PAY: 'true' }, { ...ON, PAYPAL_MODE: 'live' }, { ...ON, PAYPAL_CLIENT_ID: '' }]) {
      const { status, asked } = await ask(env);
      assert.deepEqual([status, asked], [404, []]);
    }
  });

  it('never passes on an error, an error page, or something far too large', async () => {
    const answers = [() => new Response('no', { status: 403 }), () => new Response('<html>'), () => new Response(''), () => new Response('A'.repeat(100_001)), () => { throw new TypeError('offline'); }];
    for (const answer of answers) assert.equal((await ask(ON, answer)).status, 502);
  });
});
