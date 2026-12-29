// T-112 (#134): the rate limit itself, over a local database with the real table. Synthetic addresses from the ranges
// reserved for documentation. No network.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LIMITS, checkRateLimit, rateLimitState, visitorNetwork } from '../../lib/security/rateLimit.ts';
import { RATE_KEY, rateLimitDb, rateLimitEnv } from '../helpers/d1-rate-limits.mjs';

const MINUTE = 60_000;
const NOON = Date.UTC(2026, 11, 29, 12);
const from = (address) => new Request('https://mercywelfaretrust.com/api/contact', { method: 'POST', headers: address ? { 'cf-connecting-ip': address } : {} });
const A = '192.0.2.1';
const B = '198.51.100.7';
const statuses = async (n, ...args) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push((await checkRateLimit(...args)).status);
  return out;
};

describe('rate limit (T-112)', () => {
  it('has the approved limits', () => {
    const form = { visitor: { uses: 5, windowMs: 10 * MINUTE }, site: { uses: 60, windowMs: 60 * MINUTE } };
    assert.deepEqual(LIMITS, {
      contact: form,
      'gift-aid': form,
      'donate-order': { visitor: { uses: 10, windowMs: 10 * MINUTE }, site: { uses: 300, windowMs: 60 * MINUTE } },
    });
  });

  it('allows a visitor up to the limit, then refuses until the window ends', async () => {
    const env = rateLimitEnv();
    assert.deepEqual(await statuses(6, from(A), env, 'contact', NOON), [...Array(5).fill('allowed'), 'limited']);
    assert.deepEqual(await checkRateLimit(from(A), env, 'contact', NOON + 9 * MINUTE), { status: 'limited', retryAfterSeconds: 60 });
    assert.equal((await checkRateLimit(from(A), env, 'contact', NOON + 10 * MINUTE)).status, 'allowed');
  });

  it('counts each visitor and each action separately', async () => {
    const env = rateLimitEnv();
    await statuses(6, from(A), env, 'contact', NOON);
    assert.equal((await checkRateLimit(from(B), env, 'contact', NOON)).status, 'allowed');
    assert.equal((await checkRateLimit(from(A), env, 'gift-aid', NOON)).status, 'allowed');
    assert.equal((await checkRateLimit(from(A), env, 'donate-order', NOON)).status, 'allowed');
  });

  it('refuses everyone once the site-wide limit is reached, whatever address they use', async () => {
    const env = rateLimitEnv();
    for (let i = 0; i < 60; i++) assert.equal((await checkRateLimit(from(`203.0.113.${i}`), env, 'contact', NOON)).status, 'allowed');
    assert.deepEqual(await checkRateLimit(from(B), env, 'contact', NOON + 15 * MINUTE), { status: 'limited', retryAfterSeconds: 45 * 60 });
    assert.equal((await checkRateLimit(from(B), env, 'contact', NOON + 60 * MINUTE)).status, 'allowed');
  });

  it('lets no more than the limit through when requests arrive together', async () => {
    const env = rateLimitEnv();
    const all = await Promise.all(Array.from({ length: 20 }, () => checkRateLimit(from(A), env, 'contact', NOON)));
    assert.equal(all.filter((r) => r.status === 'allowed').length, 5);
  });

  it('changes nothing in the database for a visitor who is over the limit', async () => {
    const env = rateLimitEnv();
    await statuses(5, from(A), env, 'contact', NOON);
    const before = env.RATE_LIMIT_DB.rows();
    await statuses(20, from(A), env, 'contact', NOON);
    assert.deepEqual(env.RATE_LIMIT_DB.rows(), before);
  });

  it('stores only a hash, a count and an end time, and the hash is new in every window', async () => {
    const env = rateLimitEnv();
    await checkRateLimit(from(A), env, 'contact', NOON);
    const first = env.RATE_LIMIT_DB.rows();
    assert.equal(first.length, 2);
    for (const row of first) {
      assert.deepEqual(Object.keys(row), ['bucket', 'uses', 'expires_at']);
      assert.match(row.bucket, /^[0-9a-f]{32}$/);
    }
    assert.ok(!JSON.stringify(first).includes(A));
    await checkRateLimit(from(A), env, 'contact', NOON + 10 * MINUTE);
    const visitorRows = env.RATE_LIMIT_DB.rows().filter((r) => r.uses === 1);
    assert.equal(new Set(visitorRows.map((r) => r.bucket)).size, 2);
    // Another key gives other hashes, so trial and production counts can't be matched.
    const other = { ...rateLimitEnv(), RATE_LIMIT_KEY: 'z'.repeat(32) };
    await checkRateLimit(from(A), other, 'contact', NOON);
    const known = new Set(first.map((r) => r.bucket));
    assert.ok(other.RATE_LIMIT_DB.rows().every((r) => !known.has(r.bucket)));
  });

  it('clears ended windows on the first use of an hour, and a failure to clear refuses nobody', async () => {
    const env = rateLimitEnv();
    const db = env.RATE_LIMIT_DB;
    await checkRateLimit(from(A), env, 'contact', NOON);
    db.fail.match = /^DELETE/;
    assert.equal((await checkRateLimit(from(A), env, 'contact', NOON + 60 * MINUTE)).status, 'allowed');
    assert.equal(db.rows().length, 4);
    db.fail.match = null;
    assert.equal((await checkRateLimit(from(A), env, 'contact', NOON + 120 * MINUTE)).status, 'allowed');
    assert.ok(db.rows().every((r) => r.expires_at > NOON + 120 * MINUTE));
    assert.equal(db.rows().length, 2);
  });

  it('is off with no settings, and unavailable with half of them, a short key or a failing database', async () => {
    const db = rateLimitDb();
    assert.deepEqual(await checkRateLimit(from(A), {}, 'contact', NOON), { status: 'off' });
    for (const env of [{ RATE_LIMIT_DB: db }, { RATE_LIMIT_KEY: RATE_KEY }, { RATE_LIMIT_DB: db, RATE_LIMIT_KEY: 'short' }]) {
      assert.equal(rateLimitState(env), 'misconfigured');
      assert.deepEqual(await checkRateLimit(from(A), env, 'contact', NOON), { status: 'unavailable' });
    }
    db.fail.match = /./;
    assert.deepEqual(await checkRateLimit(from(A), rateLimitEnv(db), 'contact', NOON), { status: 'unavailable' });
  });

  it('treats one IPv6 network as one visitor', async () => {
    assert.equal(visitorNetwork('2001:DB8:0:12::1'), '2001:db8:0:12');
    assert.equal(visitorNetwork('2001:0db8:0000:0012:a:b:c:d'), '2001:db8:0:12');
    assert.equal(visitorNetwork('2001:db8::1'), '2001:db8:0:0');
    assert.notEqual(visitorNetwork('2001:db8:0:13::1'), visitorNetwork('2001:db8:0:12::1'));
    assert.equal(visitorNetwork('::ffff:192.0.2.1'), '::ffff:192.0.2.1');
    assert.equal(visitorNetwork(A), A);
    const env = rateLimitEnv();
    const all = [];
    for (let i = 1; i <= 6; i++) all.push((await checkRateLimit(from(`2001:db8:0:12::${i}`), env, 'contact', NOON)).status);
    assert.equal(all.at(-1), 'limited');
  });

  it('gives requests without an address one shared count', async () => {
    assert.equal((await statuses(6, from(null), rateLimitEnv(), 'contact', NOON)).at(-1), 'limited');
  });
});
