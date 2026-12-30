// Trial and preview environments (specs/11 §5.2): emails from test hosts are marked [TEST].
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isListedAddress, isTestHost, subjectFor } from '../../lib/contact/environment.ts';

describe('test hosts', () => {
  it('treats Cloudflare preview, trial and local addresses as test, and the live domain as live', () => {
    for (const u of ['https://mwt-website-test.pages.dev/api/contact', 'https://abc123.mwt-website-preview.pages.dev/x', 'http://localhost:8788/', 'http://127.0.0.1:4173/'])
      assert.equal(isTestHost(u), true, u);
    for (const u of ['https://mercywelfaretrust.com/api/contact', 'https://www.mercywelfaretrust.com/api/gift-aid'])
      assert.equal(isTestHost(u), false, u);
  });

  it('prefixes subjects only on test hosts', () => {
    assert.equal(subjectFor('https://mwt-website-test.pages.dev/', 'Hello'), '[TEST] Hello');
    assert.equal(subjectFor('https://mercywelfaretrust.com/', 'Hello'), 'Hello');
  });

  it('matches approved test addresses whatever the spacing or letter case, and an empty list allows none (T-113)', () => {
    assert.equal(isListedAddress(' Token-A ', 'token-b, TOKEN-A'), true);
    assert.equal(isListedAddress('token-c', 'token-b, token-a'), false);
    assert.equal(isListedAddress('token', 'token-a'), false);
    for (const list of [undefined, '', ' , ']) for (const typed of ['token-a', '', ' ']) assert.equal(isListedAddress(typed, list), false);
  });
});
