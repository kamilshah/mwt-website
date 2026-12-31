// T-117: the only code that talks to Google Ads. It signs in without a stored key and can do two things: read, and
// ask Google to validate changes without making them. There is no way to make a change: every request passes
// assertHarmless(), which refuses anything else (tests/scripts/ads-check.test.mjs).
//
// Nothing from Google's answers is ever put in an error message: they can hold the account number and other account
// details, and the workflow's log is public. Only AdsError messages, all written here, may be printed.

export const API_VERSION = 'v26';
const ADS_HOST = 'https://googleads.googleapis.com';
const TIMEOUT_MS = 30_000;
const MAX_PAGES = 50;

export class AdsError extends Error {}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Refuses every Google Ads request except a search, or a set of changes marked "validate only". */
export function assertHarmless(url, body) {
  const path = /^https:\/\/googleads\.googleapis\.com\/v\d+\/customers\/\d{10}\/googleAds:(search|mutate)$/.exec(url);
  if (path?.[1] === 'search' && Object.keys(body).every((key) => key === 'query' || key === 'pageToken')) return;
  if (path?.[1] === 'mutate' && body.validateOnly === true && body.partialFailure === false) return;
  throw new AdsError('refused to send a request that could change the account');
}

async function post(fetchImpl, step, url, { headers = {}, body, method = 'POST' }) {
  let response;
  try {
    response = await fetchImpl(url, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new AdsError(`${step}: no answer (a timeout or a network failure)`);
  }
  let data;
  try {
    data = await response.json();
  } catch {
    if (response.ok) throw new AdsError(`${step}: the answer was cut short or unreadable`);
  }
  return { ok: response.ok, status: Number(response.status), data };
}

/**
 * Keyless sign-in: GitHub's signed statement of which job this is, exchanged at Google for a ten-minute token that
 * works for Google Ads only. Google's trust condition decides who may do this (docs/GOOGLE-ADS-SETUP.md §3).
 */
export async function signIn({ provider, serviceAccount, requestUrl, requestToken, fetchImpl = fetch }) {
  if (!/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider ?? '')) throw new AdsError('GOOGLE_ADS_WIF_PROVIDER is missing or malformed');
  if (!/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(serviceAccount ?? '')) throw new AdsError('the service account setting is missing or malformed');
  if (!requestUrl || !requestToken) throw new AdsError('GitHub gave this job no identity (id-token: write)');

  const ask = async (step, url, options, field) => {
    const { ok, status, data } = await post(fetchImpl, step, url, options);
    if (!ok) throw new AdsError(`${step}: refused (HTTP ${status})`);
    if (typeof data?.[field] !== 'string' || !data[field]) throw new AdsError(`${step}: the answer was incomplete`);
    return data[field];
  };
  const identity = await ask('GitHub identity', `${requestUrl}&audience=${encodeURIComponent(`https://iam.googleapis.com/${provider}`)}`, { method: 'GET', headers: { Authorization: `Bearer ${requestToken}` } }, 'value');
  const federated = await ask(
    'Google sign-in',
    'https://sts.googleapis.com/v1/token',
    {
      body: {
        grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
        audience: `//iam.googleapis.com/${provider}`,
        scope: 'https://www.googleapis.com/auth/cloud-platform',
        requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
        subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
        subjectToken: identity,
      },
    },
    'access_token',
  );
  return ask(
    'Google service account',
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`,
    { headers: { Authorization: `Bearer ${federated}` }, body: { scope: ['https://www.googleapis.com/auth/adwords'], lifetime: '600s' } },
    'accessToken',
  );
}

/** Google's error codes and where each one points, and nothing else from the answer. null if there are none. */
export function readErrors(data) {
  const details = data?.error?.details ?? data?.partialFailureError?.details;
  const errors = (Array.isArray(details) ? details : []).flatMap((d) => (Array.isArray(d?.errors) ? d.errors : []));
  if (!errors.length) return null;
  return errors.map((error) => {
    const [kind, code] = Object.entries(isObject(error?.errorCode) ? error.errorCode : {})[0] ?? [];
    const known = /^[a-zA-Z]{1,60}Error$/.test(kind ?? '') && /^[A-Z][A-Z0-9_]{1,160}$/.test(code ?? '') && !/\d{8}/.test(code);
    const path = (Array.isArray(error?.location?.fieldPathElements) ? error.location.fieldPathElements : []).map((p) => ({
      field: String(p?.fieldName ?? '').replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
      index: Number.isInteger(p?.index) ? p.index : undefined,
    }));
    return { code: known ? `${kind}.${code}` : 'an unnamed error', path };
  });
}

/** A client for one account, with only `search` and `validate`. */
export function adsClient({ customerId, loginCustomerId, token, fetchImpl = fetch }) {
  if (!/^\d{10}$/.test(customerId ?? '')) throw new AdsError('the account number setting is missing or is not 10 digits');
  if (loginCustomerId && !/^\d{10}$/.test(loginCustomerId)) throw new AdsError('the manager account number setting is not 10 digits');
  const headers = { Authorization: `Bearer ${token}`, ...(loginCustomerId ? { 'login-customer-id': loginCustomerId } : {}) };
  const send = (step, action, body) => {
    const url = `${ADS_HOST}/${API_VERSION}/customers/${customerId}/googleAds:${action}`;
    assertHarmless(url, body);
    return post(fetchImpl, step, url, { headers, body });
  };
  const refusal = (step, status, data) => {
    const codes = [...new Set((readErrors(data) ?? []).map((e) => e.code))];
    return new AdsError(`${step}: Google refused the request (HTTP ${status}${codes.length ? `, ${codes.join(', ')}` : ''})`);
  };

  return {
    /** Every row of a query. A page that is missing or malformed is a failure, never "no rows". */
    async search(step, query) {
      const rows = [];
      let pageToken;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const { ok, status, data } = await send(step, 'search', { query, ...(pageToken ? { pageToken } : {}) });
        if (!ok) throw refusal(step, status, data);
        // An empty result still names the fields that were asked for.
        const complete = isObject(data) && (Array.isArray(data.results) || (data.results === undefined && typeof data.fieldMask === 'string'));
        if (!complete || !(data.results ?? []).every(isObject)) throw new AdsError(`${step}: the answer was incomplete`);
        rows.push(...(data.results ?? []));
        pageToken = data.nextPageToken;
        if (!pageToken) return rows;
        if (typeof pageToken !== 'string') throw new AdsError(`${step}: the answer was incomplete`);
      }
      throw new AdsError(`${step}: too many results to read`);
    },
    /** Asks Google whether these changes would be accepted. Makes none of them. Returns the errors, [] if none. */
    async validate(operations) {
      const step = 'validation';
      const { ok, status, data } = await send(step, 'mutate', { mutateOperations: operations, partialFailure: false, validateOnly: true });
      const errors = readErrors(data);
      if (ok) {
        if (!isObject(data)) throw new AdsError(`${step}: the answer was incomplete`);
        if (data.error || data.partialFailureError) throw refusal(step, status, data);
        return [];
      }
      // Errors that point at one of the changes are findings about the file. Anything else is a refused request.
      const located = (e) => e.path[0]?.field === 'mutateOperations' && e.path[0].index >= 0 && e.path[0].index < operations.length;
      if (status !== 400 || !errors?.some(located)) throw refusal(step, status, data);
      return errors.map((e) => (located(e) ? { code: e.code, operation: e.path[0].index, path: e.path.slice(1) } : { code: e.code, path: [] }));
    },
  };
}
