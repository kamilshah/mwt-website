// T-035: GET /api/health, for the uptime monitor. Reports readiness only: no values, no personal data, no calls.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { handleHealth } from '../../functions/api/health.ts';
import { RATE_KEY, rateLimitDb } from '../helpers/d1-rate-limits.mjs';

const SECRET_VALUES = {
  TURNSTILE_SECRET_KEY: 'ts-secret-value',
  CONTACT_TO_EMAIL: ['inbox', 'example.net'].join('@'),
  CONTACT_FROM_EMAIL: ['website', 'example.net'].join('@'),
  GMAIL_CLIENT_ID: 'client-id-value',
  GMAIL_CLIENT_SECRET: 'client-secret-value',
  GMAIL_REFRESH_TOKEN: 'refresh-token-value',
  SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/queries/exec',
  SHEETS_WEBHOOK_SECRET: 'sheet-secret-value',
  GIFTAID_SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/giftaid/exec',
  GIFTAID_SHEETS_WEBHOOK_SECRET: 'giftaid-secret-value',
  GIFTAID_NOTIFY_EMAIL: ['giftaid', 'example.net'].join('@'),
  RATE_LIMIT_KEY: RATE_KEY,
};
const get = (env, method = 'GET') => handleHealth(new Request('https://mercywelfaretrust.com/api/health', { method }), env);

describe('GET /api/health (T-035)', () => {
  it('reports every part not configured when nothing is set', async () => {
    const res = await get({});
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok', contactForm: 'not-configured', giftAidForm: 'not-configured', failureAlerts: 'not-configured', rateLimit: 'not-configured' });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  });

  it('reports ready when everything is set, and never includes a setting value', async () => {
    const db = rateLimitDb();
    const res = await get({ ...SECRET_VALUES, RATE_LIMIT_DB: db });
    assert.equal(db.calls, 0, 'the database is never asked');
    const text = await res.text();
    assert.deepEqual(JSON.parse(text), { status: 'ok', contactForm: 'ready', giftAidForm: 'ready', failureAlerts: 'ready', rateLimit: 'ready' });
    for (const value of Object.values(SECRET_VALUES)) assert.ok(!text.includes(value), 'value leaked');
  });

  it('marks the contact form not configured without the spam-check secret', async () => {
    const rest = { ...SECRET_VALUES };
    delete rest.TURNSTILE_SECRET_KEY;
    assert.equal((await (await get(rest)).json()).contactForm, 'not-configured');
  });

  it('answers HEAD with no body and refuses other methods', async () => {
    const head = await get(SECRET_VALUES, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal((await get(SECRET_VALUES, 'POST')).status, 405);
  });
});
