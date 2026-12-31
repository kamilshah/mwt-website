#!/usr/bin/env node
// Smoke test of the deployed trial site (T-071, #109). Run by hand after a trial deployment:
//   npm run smoke:trial -- --host mwt-website-test.pages.dev --commit <full commit ID from the Deploy Trial Site run>
// It only reads pages, and sends the contact and Gift Aid endpoints requests that they refuse before anything is
// checked, saved or emailed: it never sends a verification token, a name, an email address or any other form value.
// It refuses every host except the trial project's own address, so it can't be pointed at production or a preview,
// and it never follows a redirect. It deploys nothing and changes no setting. Guide: docs/TRIAL-SMOKE-TEST.md.
// Exit codes: 0 every check passed, 1 a check failed, 2 it refused to start.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The only address this may run against (specs/09 §1). */
export const TRIAL_HOST = 'mwt-website-test.pages.dev';
const CANONICAL = 'https://mercywelfaretrust.com';
const TIMEOUT_MS = 15_000;
const READINESS = ['ready', 'not-configured'];

/** The trial origin, or an error saying why it won't run. The host must be given: there is no default. */
export function trialOrigin(host) {
  if (!host) throw new Error('No trial host was given. Use --host <trial host>; nothing was contacted.');
  if (host !== TRIAL_HOST) throw new Error(`Refused: only the trial host ${TRIAL_HOST} may be tested. Nothing was contacted.`);
  return `https://${host}`;
}

export function parseArgs(args) {
  const value = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const commit = value('--commit');
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('Give the deployed commit: --commit <40-character commit ID>. Nothing was contacted.');
  return { origin: trialOrigin(value('--host')), commit };
}

const count = (html, re) => (html.match(re) ?? []).length;
const canonicalOf = (html) => /<link rel="canonical" href="([^"]*)"/.exec(html)?.[1] ?? null;

/** Two fund pages: the first in the catalogue that takes any amount and the first with a daily rate. */
export function samplePages(funds) {
  const picks = [funds.find((f) => !f.dailyRateGbp), funds.find((f) => f.dailyRateGbp)].filter(Boolean);
  return ['/', '/about-us/', '/donate/', '/contact-us/', '/privacy-policy/', ...picks.map((f) => `/product/${f.slug}/`)];
}

/** Runs every check in order and returns [{ name, ok, detail }]. Details hold statuses and fixed labels only. */
export async function runSmokeTest({ origin, funds, fetchImpl = fetch }) {
  const results = [];
  const get = (path, init = {}) => fetchImpl(`${origin}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
  /** `check` returns a list of problems, or { problems, note }. */
  const run = async (name, check) => {
    try {
      const out = await check();
      const { problems, note = '' } = Array.isArray(out) ? { problems: out } : out;
      results.push({ name, ok: problems.length === 0, detail: problems.length ? problems.join('; ') : note });
    } catch (error) {
      results.push({ name, ok: false, detail: error?.name === 'TimeoutError' ? 'no answer in time' : 'the request failed or the answer could not be read' });
    }
  };
  const noindex = (res) => (/\bnoindex\b/i.test(res.headers.get('x-robots-tag') ?? '') ? [] : ['no "X-Robots-Tag: noindex" header']);
  const status = (res, expected) => (res.status === expected ? [] : [`status ${res.status}, expected ${expected}`]);

  let home = '';
  for (const path of samplePages(funds)) {
    await run(`page ${path}`, async () => {
      const res = await get(path);
      if (res.status !== 200) return status(res, 200);
      const html = await res.text();
      if (path === '/') home = html;
      const problems = noindex(res);
      if (canonicalOf(html) !== `${CANONICAL}${path}`) problems.push('the canonical link is not this page on the live domain');
      if (!/<main\b[^>]*id="main"/.test(html)) problems.push('no main content');
      if (count(html, /<h1\b/g) !== 1) problems.push(`${count(html, /<h1\b/g)} main headings, expected 1`);
      if (/Application error|Internal Server Error/.test(html)) problems.push('the page shows an application error');
      return problems;
    });
  }

  await run('scripts and styles used by the home page', async () => {
    const assets = [...new Set([...home.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+\.(?:js|css)[^"]*)"/g)].map((m) => m[1]))];
    if (!assets.length) return ['the home page names no scripts or styles'];
    const problems = [];
    for (const asset of assets) {
      const res = await get(asset);
      await res.arrayBuffer();
      if (res.status !== 200) problems.push(`${asset}: status ${res.status}`);
    }
    return { problems, note: `${assets.length} files` };
  });

  await run('unknown address gives a 404', async () => {
    const res = await get('/smoke-test-no-such-page/');
    return [...status(res, 404), ...noindex(res)];
  });

  await run('/robots.txt', async () => {
    const res = await get('/robots.txt');
    const text = await res.text();
    return [...status(res, 200), ...(text.includes(`Sitemap: ${CANONICAL}/sitemap.xml`) ? [] : ['it does not name the live sitemap'])];
  });

  await run('/sitemap.xml', async () => {
    const res = await get('/sitemap.xml');
    const urls = [...(await res.text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
    const problems = status(res, 200);
    if (urls.some((u) => !u.startsWith(`${CANONICAL}/`))) problems.push('it lists an address outside the live domain');
    const missing = samplePages(funds).filter((p) => !urls.includes(`${CANONICAL}${p}`));
    if (missing.length) problems.push(`it does not list ${missing.join(', ')}`);
    return { problems, note: `${urls.length} addresses` };
  });

  await run('/api/health', async () => {
    const res = await get('/api/health');
    if (res.status !== 200) return status(res, 200);
    const body = await res.json();
    const parts = ['contactForm', 'giftAidForm', 'failureAlerts', 'telemetry', 'telemetryAlerts'];
    const problems = body.status === 'ok' ? [] : ['the status is not "ok"'];
    for (const p of parts) if (!READINESS.includes(body[p])) problems.push(`${p} has no readiness`);
    // A form that isn't set up is a fact about the trial site's settings, not a broken deployment.
    return { problems, note: problems.length ? '' : parts.map((p) => `${p}: ${body[p]}`).join(', ') };
  });

  for (const path of ['/api/contact', '/api/gift-aid']) {
    const refused = async (res, allowed) => {
      const problems = allowed.includes(res.status) ? [] : [`status ${res.status}, expected ${allowed.join(' or ')}`];
      const body = await res.json().catch(() => null);
      if (body?.ok !== false) problems.push('the answer is not a refusal');
      return { problems, note: `refused with ${res.status}` };
    };
    const post = (from) => get(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: from }, body: '{}' });
    await run(`${path} refuses another site`, async () => refused(await post('https://smoke-test.invalid'), [403]));
    // No verification token: 403, or 503 when the trial form isn't set up. Both come before anything is sent or saved.
    await run(`${path} refuses an empty form`, async () => refused(await post(origin), [403, 503]));
  }
  return results;
}

export function report({ origin, commit, results, now = new Date() }) {
  const failed = results.filter((r) => !r.ok).length;
  return [
    '# Trial site smoke test',
    '',
    `- Address: ${origin}`,
    `- Commit: ${commit} (as given; the site itself does not show its commit)`,
    `- Time: ${now.toISOString()}`,
    `- Result: ${failed ? `FAIL, ${failed} of ${results.length} checks failed` : `PASS, ${results.length} checks`}`,
    '',
    '| Check | Result | Detail |',
    '|---|---|---|',
    ...results.map((r) => `| ${r.name} | ${r.ok ? 'PASS' : '**FAIL**'} | ${r.detail.replaceAll('|', '/')} |`),
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  const { funds } = JSON.parse(readFileSync(new URL('../content/funds.json', import.meta.url), 'utf8'));
  const results = await runSmokeTest({ origin: options.origin, funds });
  console.log(report({ ...options, results }));
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
}
