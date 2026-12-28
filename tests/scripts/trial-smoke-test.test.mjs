// T-071 (#109): the trial smoke test runs only against the trial host, fails loudly, and can't send or save anything.
// The form endpoints here are the site's real handlers with every setting filled in, so a probe that got too far
// would try to reach Cloudflare, Gmail or a Sheet, and the test would see it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import data from '../../content/funds.json' with { type: 'json' };
import { handleContact } from '../../functions/api/contact.ts';
import { handleGiftAid } from '../../functions/api/gift-aid.ts';
import { handleHealth } from '../../functions/api/health.ts';
import { TRIAL_HOST, parseArgs, report, runSmokeTest, samplePages, trialOrigin } from '../../scripts/trial-smoke-test.mjs';

const ORIGIN = `https://${TRIAL_HOST}`;
const LIVE = 'https://mercywelfaretrust.com';
const COMMIT = 'a'.repeat(40);
const PAGES = samplePages(data.funds);
const ENV = {
  TURNSTILE_SECRET_KEY: 'turnstile-value',
  CONTACT_TO_EMAIL: 'inbox-value',
  CONTACT_FROM_EMAIL: 'sender-value',
  GIFTAID_NOTIFY_EMAIL: 'notify-value',
  GMAIL_CLIENT_ID: 'id-value',
  GMAIL_CLIENT_SECRET: 'client-value',
  GMAIL_REFRESH_TOKEN: 'refresh-value',
  SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/queries/exec',
  SHEETS_WEBHOOK_SECRET: 'sheet-value',
  GIFTAID_SHEETS_WEBHOOK_URL: 'https://script.google.com/macros/s/giftaid/exec',
  GIFTAID_SHEETS_WEBHOOK_SECRET: 'giftaid-value',
};

const pageHtml = (path) =>
  `<html><head><link rel="canonical" href="${LIVE}${path}"/><script src="/_next/static/a.js"></script></head><body><main id="main"><h1>Page</h1></main></body></html>`;

/** A healthy trial site. `overrides` replaces the answer for a path; `env` sets the forms' settings. */
function trialSite({ overrides = {}, env = ENV } = {}) {
  const requests = [];
  const outbound = [];
  const outside = async (url) => {
    outbound.push(url);
    throw new Error('no outbound calls in this test');
  };
  const fetchImpl = async (url, init = {}) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, ORIGIN, 'only the trial host is contacted');
    assert.equal(init.redirect, 'manual', 'redirects are never followed');
    requests.push({ path: pathname, method: init.method ?? 'GET', body: init.body });
    if (overrides[pathname]) return overrides[pathname]();
    const request = () => new Request(url, { method: init.method, headers: init.headers, body: init.body });
    if (pathname === '/api/contact') return handleContact(request(), env, outside);
    if (pathname === '/api/gift-aid') return handleGiftAid(request(), env, outside);
    if (pathname === '/api/health') return handleHealth(request(), env);
    const headers = { 'X-Robots-Tag': 'noindex' };
    if (pathname === '/robots.txt') return new Response(`User-Agent: *\nAllow: /\nSitemap: ${LIVE}/sitemap.xml\n`, { headers });
    if (pathname === '/sitemap.xml') return new Response(PAGES.map((p) => `<loc>${LIVE}${p}</loc>`).join(''), { headers });
    if (pathname === '/_next/static/a.js') return new Response('1', { headers });
    if (PAGES.includes(pathname)) return new Response(pageHtml(pathname), { headers });
    return new Response('not found', { status: 404, headers });
  };
  return { fetchImpl, requests, outbound };
}

const smoke = (site) => runSmokeTest({ origin: ORIGIN, funds: data.funds, fetchImpl: site.fetchImpl });
const failures = (results) => results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.detail}`);

describe('trial smoke test: where it may run (T-071)', () => {
  it('refuses to run without a host, or against anything but the trial host', () => {
    assert.throws(() => trialOrigin(undefined), /No trial host/);
    for (const host of [
      'mercywelfaretrust.com', 'www.mercywelfaretrust.com', 'mwt-website.pages.dev', 'some-branch.mwt-website-preview.pages.dev',
      `${TRIAL_HOST}.example.com`, `${TRIAL_HOST}/`, `${TRIAL_HOST}@mercywelfaretrust.com`, `https://${TRIAL_HOST}`, 'localhost',
    ]) {
      assert.throws(() => trialOrigin(host), /Refused/, host);
    }
    assert.equal(trialOrigin(TRIAL_HOST), ORIGIN);
  });

  it('needs the full commit ID that was deployed', () => {
    for (const commit of [undefined, 'main', 'abc1234']) {
      assert.throws(() => parseArgs(['--host', TRIAL_HOST, ...(commit ? ['--commit', commit] : [])]), /commit/);
    }
    assert.deepEqual(parseArgs(['--host', TRIAL_HOST, '--commit', COMMIT]), { origin: ORIGIN, commit: COMMIT });
  });

  it('the command exits with 2 and contacts nothing when it refuses', () => {
    for (const args of [[], ['--commit', COMMIT], ['--host', 'mercywelfaretrust.com', '--commit', COMMIT]]) {
      const run = spawnSync(process.execPath, ['scripts/trial-smoke-test.mjs', ...args], { encoding: 'utf8' });
      assert.equal(run.status, 2, run.stderr);
      assert.match(run.stderr, /Nothing was contacted/i);
    }
  });
});

describe('trial smoke test: checks (T-071)', () => {
  it('passes on a healthy trial site, covering the pages, funds, robots, sitemap, health and both forms', async () => {
    const site = trialSite();
    const results = await smoke(site);
    assert.deepEqual(failures(results), []);
    const paths = new Set(site.requests.map((r) => r.path));
    for (const p of [...PAGES, '/robots.txt', '/sitemap.xml', '/api/health', '/api/contact', '/api/gift-aid']) assert.ok(paths.has(p), p);
    assert.equal(PAGES.filter((p) => p.startsWith('/product/')).length, 2);
  });

  it('never sends a form value, and never makes the real handlers contact Cloudflare, Gmail or a Sheet', async () => {
    const site = trialSite();
    await smoke(site);
    const posts = site.requests.filter((r) => r.method === 'POST');
    assert.equal(posts.length, 4);
    for (const p of posts) assert.equal(p.body, '{}');
    assert.deepEqual(site.outbound, []);
  });

  it('accepts forms that are not set up on the trial site, and says so', async () => {
    const results = await smoke(trialSite({ env: {} }));
    assert.deepEqual(failures(results), []);
    assert.match(results.find((r) => r.name === '/api/health').detail, /contactForm: not-configured/);
  });

  const broken = {
    'a page that is down': ['/donate/', () => new Response('', { status: 500 }), /page \/donate\/: status 500/],
    'a page that redirects': ['/about-us/', () => new Response('', { status: 302, headers: { Location: LIVE } }), /page \/about-us\/: status 302/],
    'a page search engines may index': ['/contact-us/', () => new Response(pageHtml('/contact-us/')), /noindex/],
    'a wrong canonical': ['/privacy-policy/', () => new Response(pageHtml('/'), { headers: { 'X-Robots-Tag': 'noindex' } }), /canonical/],
    'an empty page': ['/', () => new Response('<html></html>', { headers: { 'X-Robots-Tag': 'noindex' } }), /no main content/],
    'a missing script': ['/_next/static/a.js', () => new Response('', { status: 404 }), /a\.js: status 404/],
    'a sitemap on another host': ['/sitemap.xml', () => new Response(`<loc>${ORIGIN}/</loc>`), /outside the live domain/],
    'functions that are not deployed': ['/api/health', () => new Response('<html></html>'), /\/api\/health/],
    'a form that accepts an empty submission': ['/api/contact', () => Response.json({ ok: true }), /\/api\/contact/],
    'a request that fails': ['/robots.txt', () => Promise.reject(new Error('private detail')), /robots\.txt: the request failed/],
  };
  for (const [name, [path, answer, expected]] of Object.entries(broken)) {
    it(`fails on ${name}`, async () => {
      const found = failures(await smoke(trialSite({ overrides: { [path]: answer } }))).join('\n');
      assert.match(found, expected);
      assert.doesNotMatch(found, /private detail/);
    });
  }

  it('reports the commit, address, time and result, and no setting values', async () => {
    const now = new Date('2026-12-23T12:00:00Z');
    const good = report({ origin: ORIGIN, commit: COMMIT, now, results: await smoke(trialSite()) });
    for (const part of [COMMIT, ORIGIN, '2026-12-23T12:00:00.000Z', 'PASS']) assert.ok(good.includes(part), part);
    for (const value of Object.values(ENV)) assert.ok(!good.includes(value));
    const bad = report({ origin: ORIGIN, commit: COMMIT, now, results: [{ name: 'x', ok: false, detail: 'status 500' }] });
    assert.match(bad, /FAIL, 1 of 1 checks failed/);
  });
});
