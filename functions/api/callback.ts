// GitHub sign-in for the Decap CMS editor (step 2 of 2): GET /api/callback?code=...&state=...
// Checks the state cookie, exchanges the code for a token, and hands the token to the editor window
// that opened the sign-in popup, using Decap's postMessage handshake restricted to this site's origin.
// The token is never logged or stored. Env: GITHUB_OAUTH_CLIENT_ID, GITHUB_OAUTH_CLIENT_SECRET.

import { type AuthEnv, STATE_COOKIE } from './auth.ts';

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

/** HTML page that completes Decap's handshake. Values are JSON-encoded with "<" escaped. */
function handshakePage(origin: string, message: string, nonce: string): string {
  const enc = (v: string) => JSON.stringify(v).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>Signing in…</title></head>
<body><p>Signing in to the website editor…</p>
<script nonce="${nonce}">
(function () {
  var origin = ${enc(origin)};
  var message = ${enc(message)};
  if (!window.opener) { document.body.textContent = 'Please return to the editor window.'; return; }
  function receive(e) {
    if (e.origin !== origin) return;
    window.removeEventListener('message', receive);
    window.opener.postMessage(message, origin);
    setTimeout(function () { window.close(); }, 500);
  }
  window.addEventListener('message', receive);
  window.opener.postMessage('authorizing:github', origin);
})();
</script></body></html>`;
}

function htmlResponse(status: number, origin: string, message: string): Response {
  const nonce = crypto.randomUUID().replace(/-/g, '');
  return new Response(handshakePage(origin, message, nonce), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
      'Set-Cookie': `${STATE_COOKIE}=; Path=/api/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
      'X-Robots-Tag': 'noindex',
    },
  });
}

const failure = (reason: string) => `authorization:github:error:${JSON.stringify({ message: reason })}`;

export async function handleCallback(request: Request, env: AuthEnv, fetchImpl: Fetch = fetch as unknown as Fetch): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  if (!env.GITHUB_OAUTH_CLIENT_ID || !env.GITHUB_OAUTH_CLIENT_SECRET) {
    return htmlResponse(503, origin, failure('The website editor sign-in is not set up yet.'));
  }
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const expected = readCookie(request, STATE_COOKIE);
  if (!code || !state || !expected || state !== expected) {
    console.error('[cms-auth] rejected: state mismatch (status 400)');
    return htmlResponse(400, origin, failure('Sign-in expired or was not started from the editor. Please try again.'));
  }

  try {
    const res = await fetchImpl('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: env.GITHUB_OAUTH_CLIENT_ID,
        client_secret: env.GITHUB_OAUTH_CLIENT_SECRET,
        code,
        redirect_uri: `${origin}/api/callback`,
      }),
    });
    const data = (await res.json()) as { access_token?: string };
    if (!res.ok || !data.access_token) {
      console.error(`[cms-auth] token exchange failed (status ${res.status})`);
      return htmlResponse(502, origin, failure('GitHub did not complete the sign-in. Please try again.'));
    }
    const success = `authorization:github:success:${JSON.stringify({ token: data.access_token, provider: 'github' })}`;
    return htmlResponse(200, origin, success);
  } catch {
    console.error('[cms-auth] token exchange unreachable (status 502)');
    return htmlResponse(502, origin, failure('GitHub could not be reached. Please try again.'));
  }
}

export const onRequestGet = ({ request, env }: { request: Request; env: AuthEnv }) => handleCallback(request, env);
