// T-129: the approver's own Google sign-in, used for one upload and then given back, and the upload itself. No Google token
// is ever stored, logged or sent to the browser. What may be sent to Google Ads is decided by scripts/lib/ads-client.mjs:
// it can read, ask Google to validate, or create one new, paused campaign, and nothing else.
// cspell:ignore googleusercontent
import { AdsError, adsClient, adsCreator, type Client } from '../../../scripts/lib/ads-client.mjs';
import { checkAccountKind, describeError, findCampaign, plan, readBack } from '../../../scripts/lib/ads-plan.mjs';
import type { Campaign } from '../../../scripts/lib/ads-rules.mjs';

export type GoogleEnv = {
  /** The website's own OAuth client, in the charity's Google Cloud project. */
  ADS_GOOGLE_CLIENT_ID?: string;
  ADS_GOOGLE_CLIENT_SECRET?: string;
  /** "test" or "live". The upload stops if the account isn't of this kind. */
  ADS_ACCOUNT?: string;
  /** The advertising account's number, and its manager's number if it is reached through one. 10 digits, no dashes. */
  ADS_CUSTOMER_ID?: string;
  ADS_LOGIN_CUSTOMER_ID?: string;
};
export type GoogleSettings = { clientId: string; clientSecret: string; live: boolean; customerId: string; loginCustomerId?: string };

const SCOPE = 'https://www.googleapis.com/auth/adwords';
const TEN_DIGITS = /^\d{10}$/;

/** The settings, or null if any is missing or malformed: the upload is then off. */
export function googleSettings(env: GoogleEnv): GoogleSettings | null {
  const clientId = env.ADS_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.ADS_GOOGLE_CLIENT_SECRET?.trim();
  const customerId = env.ADS_CUSTOMER_ID?.trim() ?? '';
  const loginCustomerId = env.ADS_LOGIN_CUSTOMER_ID?.trim();
  if (!clientId?.endsWith('.apps.googleusercontent.com') || !clientSecret || !TEN_DIGITS.test(customerId)) return null;
  if ((loginCustomerId && !TEN_DIGITS.test(loginCustomerId)) || (env.ADS_ACCOUNT !== 'test' && env.ADS_ACCOUNT !== 'live')) return null;
  return { clientId, clientSecret, live: env.ADS_ACCOUNT === 'live', customerId, ...(loginCustomerId ? { loginCustomerId } : {}) };
}

const url64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const randomText = (): string => url64(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (text: string): Promise<string> => url64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

/** Where the approver signs in. "online" means Google gives no lasting token. */
export async function signInUrl(settings: GoogleSettings, redirectUri: string, state: string, verifier: string): Promise<string> {
  const query = { client_id: settings.clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, access_type: 'online', prompt: 'select_account', state, code_challenge: await sha256(verifier), code_challenge_method: 'S256' };
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(query)}`;
}

/** Swaps Google's one-time code for access that lasts up to an hour. Throws with fixed words only. */
export async function exchangeCode(settings: GoogleSettings, redirectUri: string, code: string, verifier: string, fetcher: typeof fetch): Promise<string> {
  const body = new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code, code_verifier: verifier });
  let res: Response;
  try {
    res = await fetcher('https://oauth2.googleapis.com/token', { method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new AdsError('Google couldn’t be reached. Try again');
  }
  const data = (await res.json().catch(() => null)) as { access_token?: unknown; scope?: unknown } | null;
  if (!res.ok || typeof data?.access_token !== 'string') throw new AdsError('Google didn’t complete the sign-in. Try again');
  // Someone can untick the permission on Google's screen.
  if (typeof data.scope !== 'string' || !data.scope.split(' ').includes(SCOPE)) {
    await giveBack(data.access_token, fetcher);
    throw new AdsError('Google Ads access wasn’t ticked on Google’s screen. Try again and allow it');
  }
  return data.access_token;
}

/** Gives the access back as soon as the upload is over. Best effort: it also ends by itself within the hour. */
export async function giveBack(token: string, fetcher: typeof fetch): Promise<void> {
  await fetcher('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token }), redirect: 'manual', signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
}

/** What the campaigns that are switched on may spend in a day, in the account's currency. null if it couldn't be read. */
async function runningBudget(client: Client): Promise<number | null> {
  try {
    const rows = await client.search('running budgets', "SELECT campaign.status, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.period FROM campaign WHERE campaign.status = 'ENABLED'");
    const budgets = new Map<string, number>();
    for (const row of rows) {
      const b = row.campaignBudget as { resourceName?: unknown; amountMicros?: unknown; period?: unknown } | undefined;
      // A shared budget counts once. Anything that isn't a daily amount would make the total wrong.
      if (typeof b?.resourceName !== 'string' || !/^\d+$/.test(String(b.amountMicros)) || (b.period ?? 'DAILY') !== 'DAILY') return null;
      budgets.set(b.resourceName, Number(b.amountMicros));
    }
    return [...budgets.values()].reduce((a, b) => a + b, 0) / 1_000_000;
  } catch {
    return null;
  }
}

export type Uploaded =
  /** In Google Ads and paused. `notes` holds anything that reading it back found. */
  | { outcome: 'created'; notes: string[]; running: number | null }
  /** Google won't take these ads as they are. Nothing was created. */
  | { outcome: 'refused'; notes: string[] }
  /** The request was sent and there was no clear answer: a person must look in Google Ads before anything is sent again. */
  | { outcome: 'unknown'; notes: string[] };

/**
 * Creates the campaign, paused, if Google accepts all of it and the account has none by its name. Sends the request to create
 * once. Throws AdsError only before that request, so a throw means that nothing was created.
 */
export async function uploadCampaign(campaign: Campaign, token: string, settings: GoogleSettings, fetcher: typeof fetch): Promise<Uploaded> {
  // Cloudflare's fetch doesn't know redirect: 'error'. With 'manual' a redirect isn't followed, and counts as a refusal.
  const fetchImpl: typeof fetch = (url, init) => fetcher(url, { ...init, redirect: 'manual' });
  const connection = { customerId: settings.customerId, loginCustomerId: settings.loginCustomerId, token, fetchImpl };
  const client = adsClient(connection);
  await checkAccountKind(client, { live: settings.live, currency: campaign.budget.currency });
  if (await findCampaign(client, campaign.name)) throw new AdsError('Google Ads already has a campaign with this name. Send the ads back and change the name');
  const { operations } = plan(campaign, null, settings.customerId);
  const requests = operations.map((o) => o.request);
  const words = (errors: Parameters<typeof describeError>[0][] = []) => errors.map((e) => describeError(e, operations));
  const found = await client.validate(requests);
  if (found.length) return { outcome: 'refused', notes: words(found) };

  const { outcome, errors } = await adsCreator(connection).create(requests);
  if (outcome === 'refused') return { outcome, notes: words(errors) };
  const { there, problems } = await readBack(client, campaign, settings.customerId);
  if (outcome === 'unknown') return { outcome, notes: there === true ? ['A campaign with this name is there', ...problems] : problems };
  return { outcome, notes: problems, running: await runningBudget(client) };
}
