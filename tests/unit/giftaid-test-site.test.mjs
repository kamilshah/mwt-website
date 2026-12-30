// T-113 (#132, #201, REQ-GA-FORM-001): on the trial site and other test hosts the Gift Aid form takes only approved test
// addresses. Anything else is refused before it is saved or emailed. Plain tokens only; no network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleGiftAid } from '../../functions/api/gift-aid.ts';
import { captureLogs } from '../helpers/fake-paypal.mjs';
import { FORM_POSTCODE } from '../helpers/privacy-samples.mjs';

const at = (name) => [name, 'example.org'].join('@');
const LISTED = at('token-tester');
const OTHER = at('token-other');
const SHEET_URL = 'https://script.google.com/macros/s/SYNTHETIC/exec';
const TRIAL = 'https://mwt-website-test.pages.dev';
const LIVE = 'https://mercywelfaretrust.com';
const ENV = {
  CONTACT_FROM_EMAIL: at('token-sender'),
  GIFTAID_NOTIFY_EMAIL: at('token-notify'),
  GMAIL_CLIENT_ID: 'SYNTHETIC',
  GMAIL_CLIENT_SECRET: 'SYNTHETIC',
  GMAIL_REFRESH_TOKEN: 'SYNTHETIC',
  GIFTAID_SHEETS_WEBHOOK_URL: SHEET_URL,
  GIFTAID_SHEETS_WEBHOOK_SECRET: 'SYNTHETIC',
  TURNSTILE_SECRET_KEY: 'SYNTHETIC',
  RECEIPT_TEST_RECIPIENTS: `${at('token-first')}, ${LISTED}`,
};
const TYPED = { firstName: 'Token-Alpha', surname: 'Token-Bravo', houseNameOrNumber: 'Token-Charlie', street: 'Token-Delta', town: 'Token-Echo', postcode: FORM_POSTCODE };

async function send(origin, email, env = ENV, typed = TYPED) {
  const done = { saved: 0, emails: 0 };
  const fetchImpl = async (url) => {
    if (url.includes('turnstile')) return { ok: true, status: 200, json: async () => ({ success: true }) };
    if (url === SHEET_URL) done.saved++;
    else if (!url.includes('oauth2')) done.emails++;
    return { ok: true, status: 200, json: async () => ({ ok: true, access_token: 'SYNTHETIC' }) };
  };
  const request = new Request(`${origin}/api/gift-aid`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ title: '', ...typed, email, declaration: true, turnstileToken: 'TOKEN' }),
  });
  const { result, lines } = await captureLogs(() => handleGiftAid(request, env, fetchImpl));
  return { status: result.status, body: await result.json(), lines, ...done };
}

describe('Gift Aid form on a test host (T-113)', () => {
  it('refuses an address that is not on the list, before anything is saved or emailed, and logs nothing typed', async () => {
    for (const host of [TRIAL, 'https://abc123.mwt-website-preview.pages.dev', 'http://localhost:8788']) {
      const r = await send(host, OTHER);
      assert.deepEqual([r.status, r.saved, r.emails], [422, 0, 0], host);
      assert.deepEqual(Object.keys(r.body.errors), ['email']);
      assert.match(r.body.errors.email, /test version of the website/);
      assert.deepEqual(r.lines, ['[gift-aid] rejected: not a test address (status 422)']);
      assert.ok(!JSON.stringify(r.body).includes(OTHER));
    }
  });

  it('refuses every address while the list is missing or empty, whatever RECEIPT_MODE says', async () => {
    for (const over of [{ RECEIPT_TEST_RECIPIENTS: undefined }, { RECEIPT_TEST_RECIPIENTS: '' }, { RECEIPT_TEST_RECIPIENTS: ' , ' }, { RECEIPT_TEST_RECIPIENTS: undefined, RECEIPT_MODE: 'live' }]) {
      const r = await send(TRIAL, LISTED, { ...ENV, ...over });
      assert.deepEqual([r.status, r.saved, r.emails], [422, 0, 0]);
    }
  });

  it('accepts a listed address in any letter case, and still shows ordinary mistakes first', async () => {
    for (const email of [LISTED, LISTED.toUpperCase()]) {
      const r = await send(TRIAL, email);
      assert.deepEqual([r.status, r.body.ok, r.saved, r.emails], [200, true, 1, 2]);
    }
    const r = await send(TRIAL, OTHER, ENV, { ...TYPED, surname: '' });
    assert.deepEqual([r.status, Object.keys(r.body.errors)], [422, ['surname']]);
  });

  it('changes nothing on the live domain, with or without a list', async () => {
    for (const env of [ENV, { ...ENV, RECEIPT_TEST_RECIPIENTS: undefined }]) {
      const r = await send(LIVE, OTHER, env);
      assert.deepEqual([r.status, r.saved, r.emails], [200, 1, 2]);
    }
  });
});
