// GitHub sign-in for the CMS editor: /api/auth and /api/callback (Cloudflare Pages Functions).
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { handleAuth, STATE_COOKIE } from '../../functions/api/auth.ts';
import { handleCallback } from '../../functions/api/callback.ts';

const ORIGIN = 'https://mercywelfaretrust.com';
const ENV = { GITHUB_OAUTH_CLIENT_ID: 'client-id', GITHUB_OAUTH_CLIENT_SECRET: 'client-secret' };

let logs;
let original;
beforeEach(() => {
  logs = [];
  original = console.error;
  console.error = (...a) => logs.push(a.join(' '));
});
afterEach(() => {
  console.error = original;
});

const callback = (query, cookie) =>
  new Request(`${ORIGIN}/api/callback?${new URLSearchParams(query)}`, { headers: cookie ? { cookie } : {} });

function github({ ok = true, token = 'gho_secret_token' } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok, status: ok ? 200 : 401, json: async () => (token ? { access_token: token } : { error: 'bad_verification_code' }) };
  };
  fn.calls = calls;
  return fn;
}

describe('/api/auth', () => {
  it('redirects to GitHub with a state value and sets it in an HttpOnly cookie', () => {
    const res = handleAuth(new Request(`${ORIGIN}/api/auth?provider=github`), ENV, () => 'state-123');
    assert.equal(res.status, 302);
    const location = new URL(res.headers.get('location'));
    assert.equal(location.origin + location.pathname, 'https://github.com/login/oauth/authorize');
    assert.equal(location.searchParams.get('client_id'), 'client-id');
    assert.equal(location.searchParams.get('redirect_uri'), `${ORIGIN}/api/callback`);
    assert.equal(location.searchParams.get('state'), 'state-123');
    assert.equal(location.searchParams.get('scope'), 'public_repo');
    const cookie = res.headers.get('set-cookie');
    assert.match(cookie, new RegExp(`^${STATE_COOKIE}=state-123;`));
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/api/callback']) assert.ok(cookie.includes(flag), flag);
  });

  it('says it is not set up when the client id is missing', () => {
    assert.equal(handleAuth(new Request(`${ORIGIN}/api/auth`), {}).status, 503);
  });
});

describe('/api/callback', () => {
  it('rejects a missing or mismatched state and never calls GitHub', async () => {
    const gh = github();
    assert.equal((await handleCallback(callback({ code: 'c', state: 'a' }, `${STATE_COOKIE}=b`), ENV, gh)).status, 400);
    assert.equal((await handleCallback(callback({ code: 'c', state: 'a' }), ENV, gh)).status, 400);
    assert.equal(gh.calls.length, 0);
  });

  it('exchanges the code and returns a handshake page restricted to this origin', async () => {
    const gh = github();
    const res = await handleCallback(callback({ code: 'the-code', state: 's1' }, `other=1; ${STATE_COOKIE}=s1`), ENV, gh);
    assert.equal(res.status, 200);
    assert.deepEqual(gh.calls[0].body, { client_id: 'client-id', client_secret: 'client-secret', code: 'the-code', redirect_uri: `${ORIGIN}/api/callback` });
    const html = await res.text();
    assert.ok(html.includes(`var origin = "${ORIGIN}"`));
    assert.ok(html.includes('authorization:github:success:'));
    assert.ok(html.includes('if (e.origin !== origin) return;'));
    assert.ok(!html.includes("postMessage(message, '*')") && !html.includes('postMessage(message, "*")'), 'never posts the token to any origin');
    const csp = res.headers.get('content-security-policy');
    const nonce = csp.match(/'nonce-([a-f0-9]+)'/)[1];
    assert.ok(html.includes(`<script nonce="${nonce}">`));
    assert.match(res.headers.get('set-cookie'), /Max-Age=0/, 'state cookie is cleared');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.ok(!logs.join('\n').includes('gho_secret_token'), 'token never logged');
  });

  it('escapes "<" so a crafted token cannot break out of the script', async () => {
    const res = await handleCallback(callback({ code: 'c', state: 's' }, `${STATE_COOKIE}=s`), ENV, github({ token: '</script><script>alert(1)' }));
    const html = await res.text();
    assert.ok(!html.includes('</script><script>alert(1)'));
    assert.ok(html.includes('\\u003c/script>'));
  });

  it('reports a failed exchange without logging secrets', async () => {
    const res = await handleCallback(callback({ code: 'c', state: 's' }, `${STATE_COOKIE}=s`), ENV, github({ ok: false, token: null }));
    assert.equal(res.status, 502);
    assert.ok((await res.text()).includes('authorization:github:error:'));
    assert.deepEqual(logs, ['[cms-auth] token exchange failed (status 401)']);
  });

  it('says it is not set up when secrets are missing', async () => {
    assert.equal((await handleCallback(callback({ code: 'c', state: 's' }, `${STATE_COOKIE}=s`), {}, github())).status, 503);
  });
});
