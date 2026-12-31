// Security headers and preview noindex in public/_headers (Cloudflare Pages).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parseHeaders } from '../../scripts/serve-local-preview.mjs';

const rules = parseHeaders(readFileSync('public/_headers', 'utf8').split('\n'));
const rule = (pattern) => rules.find((r) => r.pattern === pattern);
const header = (pattern, name) => rule(pattern)?.headers.find(([k]) => k === name)?.[1];

describe('public/_headers', () => {
  it('sets the baseline security headers on every page', () => {
    assert.equal(header('/*', 'X-Content-Type-Options'), 'nosniff');
    assert.equal(header('/*', 'Referrer-Policy'), 'strict-origin-when-cross-origin');
    assert.equal(header('/*', 'X-Frame-Options'), 'DENY');
    assert.match(header('/*', 'Permissions-Policy'), /camera=\(\)/);
    assert.match(header('/*', 'Strict-Transport-Security'), /max-age=\d+/);
  });

  it('has a strict Content Security Policy that only allows the site, Turnstile and Google Analytics (T-126, #182)', () => {
    const csp = header('/*', 'Content-Security-Policy');
    for (const directive of ["default-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
      assert.ok(csp.includes(directive), directive);
    }
    const hosts = [...csp.matchAll(/https:\/\/[^\s;]+/g)].map((m) => m[0]);
    assert.deepEqual([...new Set(hosts)], ['https://challenges.cloudflare.com', 'https://www.googletagmanager.com', 'https://*.google-analytics.com']);
    // Google may run its tag, and be sent measurements; it gets no frame, style or font, and no advertising address is allowed.
    const TAG = 'https://www.googletagmanager.com';
    const MEASURE = 'https://*.google-analytics.com';
    const sources = new Map(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
    assert.deepEqual(sources.get('script-src'), ["'self'", "'unsafe-inline'", 'https://challenges.cloudflare.com', TAG]);
    assert.deepEqual(sources.get('img-src'), ["'self'", 'data:', TAG, MEASURE]);
    assert.deepEqual(sources.get('connect-src'), ["'self'", TAG, MEASURE]);
    for (const [directive, allowed] of sources) if (!['script-src', 'img-src', 'connect-src'].includes(directive)) assert.ok(!allowed.join().includes('google'), directive);
    assert.ok(!header('/admin/*', 'Content-Security-Policy').includes('google'), 'the editor has no analytics');
    assert.ok(!csp.includes("'unsafe-eval'"));
  });

  it('allows PayPal on the basket page only, with and without the trailing slash (T-105, #197)', () => {
    const PAYPAL = ['https://*.paypal.com', 'https://*.paypalobjects.com'];
    const parse = (csp) => new Map(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));
    const site = parse(header('/*', 'Content-Security-Policy'));
    for (const path of ['/donate/basket', '/donate/basket/']) {
      // Nothing but the policy changes, and the site-wide one is dropped first (Cloudflare would otherwise join them).
      assert.deepEqual(rule(path).headers.map(([k]) => k), ['! Content-Security-Policy', 'Content-Security-Policy'], path);
      const basket = parse(header(path, 'Content-Security-Policy'));
      assert.deepEqual([...basket.keys()], [...site.keys()], path);
      for (const [directive, sources] of site) {
        const added = ['script-src', 'style-src', 'img-src', 'connect-src', 'frame-src'].includes(directive) ? PAYPAL : [];
        assert.deepEqual(basket.get(directive), [...sources, ...added], `${path} ${directive}`);
      }
    }
    for (const r of rules.filter((x) => !x.pattern.startsWith('/donate/basket'))) assert.ok(!JSON.stringify(r).includes('paypal'), r.pattern);
  });

  it('gives the CMS editor its own policy and keeps it out of search engines', () => {
    const admin = rule('/admin/*');
    assert.ok(admin.headers.some(([k]) => k === '! Content-Security-Policy'), 'site-wide CSP is detached');
    assert.match(header('/admin/*', 'Content-Security-Policy'), /connect-src 'self' https:\/\/api\.github\.com/);
    assert.equal(header('/admin/*', 'X-Robots-Tag'), 'noindex');
  });

  it('marks every pages.dev preview and pre-launch host noindex', () => {
    assert.equal(header('https://:project.pages.dev/*', 'X-Robots-Tag'), 'noindex');
    assert.equal(header('https://:version.:project.pages.dev/*', 'X-Robots-Tag'), 'noindex');
  });
});
