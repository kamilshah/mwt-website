// T-034: secrets never reach the browser. Static checks over the source and the workflows, so they run on every
// `npm test` without a build:
//  1. Browser code reads only NEXT_PUBLIC_* settings (and NODE_ENV); none of those is named like a secret, except
//     the Turnstile site key, which is public by design.
//  2. Browser code never imports server-only modules (Pages Functions, the Gmail, Sheet and Turnstile helpers).
//  3. Workflows only feed NEXT_PUBLIC_* settings from GitHub variables, never from secrets.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const BROWSER_ROOTS = ['app', 'components', 'lib'];
const SERVER_ONLY = [
  /(^|\/)functions\//,
  /lib\/contact\/(gmail|sheet|turnstile)(\.ts)?$/,
  /lib\/giftaid\/sheet(\.ts)?$/,
  /lib\/notify\/sender(\.ts)?$/,
  /lib\/donation\/(payment|http|receipt)(\.ts)?$/,
  /lib\/paypal\//,
  /lib\/donation\/(appsScriptLedger|recording)(\.ts)?$/, // T-086, T-088: signed calls to the donations Sheet
  /lib\/donation\/(temporaryStore|d1Store)(\.ts)?$/, // T-102: encrypted temporary donor details
  /lib\/donation\/(checkoutDetails|submission)(\.ts)?$/, // T-097: what checkout stores, and its references
  /lib\/donation\/(alertRouting|d1AlertHistory)(\.ts)?$/, // T-100: sending donation alerts
  /lib\/telemetry\/store(\.ts)?$/, // T-120: keeps the trial site's events and sends alerts
  /lib\/donation\/orderRecovery(\.ts)?$/, // T-098: asks PayPal again about an order that timed out
];
const PUBLIC_BY_DESIGN = new Set(['NEXT_PUBLIC_TURNSTILE_SITE_KEY']);

function files(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

// Server-side helpers that the functions use live under lib/contact, lib/giftaid, lib/paypal and lib/notify (the
// notification sender, T-085), plus the donation payment and HTTP helpers (T-087), the receipt step (T-089) and the
// workflow's signed Sheet clients (T-086, T-088), the encrypted temporary store (T-102, T-097), alert sending (T-100) and the order check (T-098);
// they may read env (they get it as a parameter, not from process.env) and may import each other. Everything else under
// the roots can end up in browser bundles.
const isServerHelper = (p) =>
  /^lib\/(contact|giftaid|notify|paypal)\//.test(p) || /^lib\/donation\/(payment|http|receipt|appsScriptLedger|recording|temporaryStore|d1Store|checkoutDetails|submission|alertRouting|d1AlertHistory|orderRecovery)\.ts$/.test(p) || p === 'lib/telemetry/store.ts';
const browserFiles = BROWSER_ROOTS.flatMap(files).filter((p) => !isServerHelper(p));

describe('secrets never reach the browser (T-034)', () => {
  it('finds the browser code to check', () => {
    assert.ok(browserFiles.length > 50, `only ${browserFiles.length} files found`);
  });

  it('browser code reads only public NEXT_PUBLIC_* settings', () => {
    const problems = [];
    for (const f of browserFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
        const name = m[1];
        if (name === 'NODE_ENV') continue;
        if (!name.startsWith('NEXT_PUBLIC_')) problems.push(`${f}: reads ${name} (server-only setting)`);
        else if (/SECRET|TOKEN|PASSWORD|PRIVATE|_KEY$/.test(name) && !PUBLIC_BY_DESIGN.has(name)) problems.push(`${f}: ${name} looks like a secret`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('browser code never imports Pages Functions or the server-only helpers', () => {
    const problems = [];
    for (const f of browserFiles) {
      for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1];
        const resolved = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? path.normalize(path.join(path.dirname(f), spec)) : spec;
        if (SERVER_ONLY.some((re) => re.test(resolved))) problems.push(`${f} imports ${spec}`);
      }
    }
    assert.deepEqual(problems, []);
  });

  it('workflows never feed a NEXT_PUBLIC_* setting from a secret', () => {
    const problems = [];
    for (const f of readdirSync('.github/workflows').filter((x) => x.endsWith('.yml'))) {
      readFileSync(`.github/workflows/${f}`, 'utf8').split('\n').forEach((line, i) => {
        if (/NEXT_PUBLIC_[A-Z0-9_]+\s*:/.test(line) && /secrets\./.test(line)) problems.push(`${f}:${i + 1}`);
      });
    }
    assert.deepEqual(problems, []);
  });
});
