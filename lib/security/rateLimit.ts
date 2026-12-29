// T-112 (#134; owner's approval 2026-12-28): limits how often the forms and checkout can be used, counted in a small
// Cloudflare D1 table (integrations/cloudflare-d1/rate-limits/). docs/RATE-LIMITING.md.
// - Checked only after Turnstile has passed, so a flood without valid tokens writes nothing. D1's free daily
//   allowance is shared by the whole account, including the donor-details database.
// - A visitor's address is never stored or logged. It becomes a keyed hash that is different in every time window, so
//   it can't be followed from one window to the next.
// - Each count is one statement, so two requests at the same moment can't both take the last place.
// - Once a visitor's limit is reached, their further requests change nothing in the database.
// - Never throws. It answers with a fixed word, and each caller decides what a missing counter means for it.
// Nothing here is specific to one charity.

/** The part of Cloudflare's D1 API used here. Its own type: this file has nothing to do with the donor-details store. */
interface CounterDb {
  prepare(sql: string): CounterStatement;
}
interface CounterStatement {
  bind(...values: (string | number)[]): CounterStatement;
  first<R>(): Promise<R | null>;
  run(): Promise<unknown>;
}

export type RateLimitEnv = {
  RATE_LIMIT_DB?: CounterDb;
  /** Keys the hash. At least 32 characters, different for trial and production, used for nothing else. */
  RATE_LIMIT_KEY?: string;
};

type Limit = { uses: number; windowMs: number };
export type LimitedAction = 'contact' | 'gift-aid' | 'donate-order';

const MINUTE = 60_000;
/** Site-wide limits cap the damage when many addresses are used at once. */
export const LIMITS: Record<LimitedAction, { visitor: Limit; site: Limit }> = {
  contact: { visitor: { uses: 5, windowMs: 10 * MINUTE }, site: { uses: 60, windowMs: 60 * MINUTE } },
  'gift-aid': { visitor: { uses: 5, windowMs: 10 * MINUTE }, site: { uses: 60, windowMs: 60 * MINUTE } },
  'donate-order': { visitor: { uses: 10, windowMs: 10 * MINUTE }, site: { uses: 300, windowMs: 60 * MINUTE } },
};

/**
 * allowed: counted, carry on. limited: refuse, and say when to try again. off: not set up here.
 * unavailable: set up, but it couldn't be used (a database error, or half of the settings).
 */
export type RateLimitResult = { status: 'allowed' } | { status: 'limited'; retryAfterSeconds: number } | { status: 'off' } | { status: 'unavailable' };

const MIN_KEY_LENGTH = 32;

export function rateLimitState(env: RateLimitEnv): 'on' | 'off' | 'misconfigured' {
  if (!env.RATE_LIMIT_DB && !env.RATE_LIMIT_KEY) return 'off';
  return env.RATE_LIMIT_DB && (env.RATE_LIMIT_KEY?.length ?? 0) >= MIN_KEY_LENGTH ? 'on' : 'misconfigured';
}

/** The first four groups of an IPv6 address: one home or phone has all the addresses that share them. */
export function visitorNetwork(address: string): string {
  const a = address.trim().toLowerCase();
  if (!a.includes(':') || a.includes('.')) return a;
  const [head, tail] = a.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

async function hash(key: string, parts: (string | number)[]): Promise<string> {
  const bytes = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', bytes.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes.encode(JSON.stringify(parts))));
  return Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Takes one place in the window. The new count, or null when every place is taken (nothing is written then). */
async function take(db: CounterDb, bucket: string, limit: Limit, expiresAt: number): Promise<number | null> {
  const row = await db
    .prepare(
      'INSERT INTO request_counts (bucket, uses, expires_at) VALUES (?, 1, ?) ON CONFLICT (bucket) DO UPDATE SET uses = uses + 1 WHERE uses < ? RETURNING uses',
    )
    .bind(bucket, expiresAt, limit.uses)
    .first<{ uses: number }>();
  return row?.uses ?? null;
}

/** Counts this request against the visitor's limit, then the whole site's. */
export async function checkRateLimit(request: Request, env: RateLimitEnv, action: LimitedAction, now: number = Date.now()): Promise<RateLimitResult> {
  const state = rateLimitState(env);
  if (state !== 'on') return { status: state === 'off' ? 'off' : 'unavailable' };
  const db = env.RATE_LIMIT_DB as CounterDb;
  const key = env.RATE_LIMIT_KEY as string;
  const { visitor, site } = LIMITS[action];
  const windowOf = (limit: Limit) => now - (now % limit.windowMs);
  const limited = (limit: Limit): RateLimitResult => ({ status: 'limited', retryAfterSeconds: Math.ceil((windowOf(limit) + limit.windowMs - now) / 1000) });
  try {
    // Cloudflare sets this header itself; a visitor can't. Without it (never on Cloudflare), everyone shares one count.
    const network = visitorNetwork(request.headers.get('cf-connecting-ip') ?? '');
    const visitorKey = await hash(key, ['visitor', action, windowOf(visitor), network]);
    if ((await take(db, visitorKey, visitor, windowOf(visitor) + visitor.windowMs)) === null) return limited(visitor);

    const siteKey = await hash(key, ['site', action, windowOf(site)]);
    const used = await take(db, siteKey, site, windowOf(site) + site.windowMs);
    if (used === null) return limited(site);
    // The first request of each hour clears the windows that have ended. A failure here doesn't refuse the visitor.
    if (used === 1) await db.prepare('DELETE FROM request_counts WHERE expires_at <= ?').bind(now).run().catch(() => undefined);
    return { status: 'allowed' };
  } catch {
    return { status: 'unavailable' };
  }
}
