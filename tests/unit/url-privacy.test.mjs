// T-083 (#140): what visitors type in a form never reaches a URL, so it can't end up in browser history, server
// or Cloudflare logs, analytics or referrers (constitution R4; specs/08 §4). The rendered check is
// tests/e2e/url-privacy.spec.mjs; this static guard also covers forms that are switched off in the default build.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(tsx|ts)$/.test(e.name) && !/\.test\.|\.agent\.test\./.test(e.name) ? [p] : [];
  });
}
const sources = [...walk('app'), ...walk('components')].map((file) => ({ file, text: readFileSync(file, 'utf8') }));
const isClient = (text) => /^\s*['"]use client['"];?/.test(text);

describe('form values never reach a URL (T-083)', () => {
  const forms = sources.filter((s) => /<form[\s>]/.test(s.text));

  it('finds the forms it guards', () => {
    for (const name of ['ContactForm.tsx', 'GiftAidForm.tsx', 'Checkout.tsx', 'AddToBasket.tsx']) {
      assert.ok(forms.some((f) => f.file.endsWith(name)), name);
    }
  });

  it('every form posts, or has no named fields, so a submission before scripts load puts nothing in the address', () => {
    for (const { file, text } of forms) {
      const formTags = [...text.matchAll(/<form\b[^>]*>/g)].map((m) => m[0]);
      if (formTags.every((tag) => /\bmethod=["']post["']/i.test(tag))) continue;
      // A GET (the default) submits each named control as ?name=value. Unnamed controls are never submitted.
      assert.doesNotMatch(text, /<(input|select|textarea)\b[^>]*\sname=/s, `${file}: add method="post", or keep form controls unnamed`);
    }
  });

  it('client components never navigate to, open or build a URL', () => {
    const NAVIGATION = /\blocation\.(href|assign|replace|search)\b|\bhistory\.(pushState|replaceState)\b|\brouter\.(push|replace)\b|\bwindow\.open\(|\bURLSearchParams\b|\buseSearchParams\b|[?&][a-z_]+=\$\{/;
    const clients = sources.filter((s) => isClient(s.text));
    assert.ok(clients.length >= 5, 'client components found');
    for (const { file, text } of clients) assert.doesNotMatch(text, NAVIGATION, file);
  });

  // T-129: an exception. It is staff only, goes to Google's own address, and is given nothing that was typed.
  it('apart from the checkout, only the staff ads page opens an address, and only Google’s sign-in', () => {
    const file = path.join('components', 'staff', 'googleSignIn.ts');
    const openers = sources.filter((s) => /\blocation\.(href|assign|replace)\b|\bhistory\.(pushState|replaceState)\b|\bwindow\.open\(/.test(s.text)).map((s) => s.file);
    assert.deepEqual(openers, [file]);
    const text = sources.find((s) => s.file === file).text;
    assert.equal(text.match(/location\.assign\(/g).length, 1);
    assert.match(text, /if \(!url\.startsWith\('https:\/\/accounts\.google\.com\/'\)\) throw[^\n]*\n\s*window\.location\.assign\(url\);/);
    assert.match(text, /replaceState\(null, '', window\.location\.pathname\)/);
    const users = sources.filter((s) => s.text.includes('./googleSignIn')).map((s) => s.file);
    assert.deepEqual(users, [path.join('components', 'staff', 'AdsMaker.tsx')]);
    assert.match(sources.find((s) => s.file === users[0]).text, /openGoogleSignIn\(reply\.url\)/);
  });

  it('the checkout leaves only for the payment page the server named, and only ever removes things from its own address (T-134)', () => {
    const calls = sources.flatMap((s) => [...s.text.matchAll(/\bgoTo\(([^)]*)\)/g)].map((m) => `${path.basename(s.file)}: ${m[1]}`));
    assert.deepEqual(calls, ['useDonation.ts: order.approveUrl']);
    const helper = readFileSync('lib/donation/pageLoad.ts', 'utf8');
    assert.deepEqual([...helper.matchAll(/\b(?:location|history)\.\w+\([^)]*\)/g)].map((m) => m[0]), ['location.assign(url)', 'location.reload()', "history.replaceState(window.history.state, '', window.location.pathname)"]);
  });

  it('sends every form submission as a POST body', () => {
    let calls = 0;
    for (const { file, text } of forms) {
      for (const call of text.matchAll(/\bawait post\(\s*[A-Za-z_.]+\s*,\s*\{([^}]*)/g)) {
        calls += 1;
        assert.match(call[1], /method:\s*'POST'/, `${file}: ${call[0].slice(0, 60)}`);
      }
    }
    assert.ok(calls >= 2, 'the contact and Gift Aid form submissions were found');
  });
});
