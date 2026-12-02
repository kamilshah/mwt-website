// GitHub sign-in for the Decap CMS editor at /admin/ (step 1 of 2): GET /api/auth
// Redirects to GitHub with a one-time "state" value stored in an HttpOnly cookie (checked in
// /api/callback to stop forged logins). Env: GITHUB_OAUTH_CLIENT_ID.

export type AuthEnv = { GITHUB_OAUTH_CLIENT_ID?: string; GITHUB_OAUTH_CLIENT_SECRET?: string };

export const STATE_COOKIE = 'mwt_cms_oauth_state';

export function handleAuth(request: Request, env: AuthEnv, makeState: () => string = () => crypto.randomUUID()): Response {
  if (!env.GITHUB_OAUTH_CLIENT_ID) {
    return new Response('The website editor sign-in is not set up yet.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const origin = new URL(request.url).origin;
  const state = makeState();
  const authorize = new URL('https://github.com/login/oauth/authorize');
  authorize.searchParams.set('client_id', env.GITHUB_OAUTH_CLIENT_ID);
  authorize.searchParams.set('redirect_uri', `${origin}/api/callback`);
  // "public_repo" lets the editor open pull requests on this public repository with their own account,
  // without access to any private repository the account can reach. If the repository is ever made private
  // again, this must go back to "repo" (specs/09 §7).
  authorize.searchParams.set('scope', 'public_repo');
  authorize.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      'Set-Cookie': `${STATE_COOKIE}=${state}; Path=/api/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      'Cache-Control': 'no-store',
    },
  });
}

export const onRequestGet = ({ request, env }: { request: Request; env: AuthEnv }) => handleAuth(request, env);
