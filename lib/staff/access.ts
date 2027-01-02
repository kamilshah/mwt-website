// T-128: who is signed in. Cloudflare Access signs every request it lets through; the server checks that token
// itself and then its own list of editors (docs/PAGE-MAKER-SETUP.md). Anything missing means no. Web Crypto only.

export type AccessEnv = {
  /** The Access team address, such as "team-name.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's audience (AUD) tag. */
  ACCESS_AUD?: string;
  /** Editors' sign-in email addresses, separated by commas. Set as a secret; never logged or sent to the page. */
  STAFF_EDITORS?: string;
};

export type Signed = { ok: true; actor: string; email: string } | { ok: false; status: 401 | 403 | 503 };
type Jwk = JsonWebKey & { kid?: string };
export type CertFetcher = (url: string) => Promise<{ keys: Jwk[] }>;

const fetchCerts: CertFetcher = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error('certs unavailable');
  return (await res.json()) as { keys: Jwk[] };
};

const bytes = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const json = (s: string): Record<string, unknown> => JSON.parse(new TextDecoder().decode(bytes(s))) as Record<string, unknown>;

export const emailsIn = (list: string | undefined): string[] => (list ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
export const editorsOf = (env: AccessEnv): string[] => emailsIn(env.STAFF_EDITORS);

/** An ID that stands for a person in records, without storing their address. */
export async function actorId(email: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email.toLowerCase()));
  return `u_${[...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function signedEditor(request: Request, env: AccessEnv, certs: CertFetcher = fetchCerts, now = Date.now()): Promise<Signed> {
  const team = env.ACCESS_TEAM_DOMAIN?.trim();
  const aud = env.ACCESS_AUD?.trim();
  const editors = editorsOf(env);
  if (!team || !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud || !editors.length) return { ok: false, status: 503 };
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { ok: false, status: 401 };
  try {
    const [head = '', body = '', signature = ''] = token.split('.');
    const header = json(head);
    const claims = json(body);
    if (header.alg !== 'RS256') return { ok: false, status: 401 };
    const jwk = (await certs(`https://${team}/cdn-cgi/access/certs`)).keys.find((k) => k.kid === header.kid);
    if (!jwk) return { ok: false, status: 401 };
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes(signature), new TextEncoder().encode(`${head}.${body}`));
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!good || claims.iss !== `https://${team}` || !audiences.includes(aud)) return { ok: false, status: 401 };
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now) return { ok: false, status: 401 };
    if (typeof claims.nbf === 'number' && claims.nbf * 1000 > now + 60_000) return { ok: false, status: 401 };
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
    if (!editors.includes(email)) return { ok: false, status: 403 };
    return { ok: true, actor: await actorId(email), email };
  } catch {
    return { ok: false, status: 401 };
  }
}
