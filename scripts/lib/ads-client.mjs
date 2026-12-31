// T-117, T-119: the only code that talks to Google Ads. It signs in without a stored key, and has two clients:
// - adsClient() can read, and ask Google to validate changes without making them. assertHarmless() refuses anything else.
// - adsCreator() can do one thing: create one new campaign, paused. assertPausedCreate() refuses anything else.
// Nothing here can change, switch on or remove something that exists (tests/scripts/ads-check.test.mjs).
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

// The only kinds of item that a new campaign may hold.
const CREATABLE = ['campaignBudget', 'campaign', 'campaignCriterion', 'adGroup', 'adGroupCriterion', 'adGroupAd', 'asset', 'campaignAsset'];

const MATCHES = ['BROAD', 'PHRASE', 'EXACT'];
const isText = (v) => typeof v === 'string' && v.trim() !== '';
/** True when the item is an object with exactly these fields: none missing, none extra. */
const exactly = (item, ...fields) => isObject(item) && Object.keys(item).sort().join() === fields.sort().join();
/** The same, but the fields in the second list may be missing. */
const allowing = (item, fields, optional) => isObject(item) && exactly(item, ...fields, ...optional.filter((field) => field in item));
const isMicros = (v) => typeof v === 'string' && /^[1-9]\d*$/.test(v);
const isUrls = (v) => Array.isArray(v) && v.length === 1 && isText(v[0]);
const isTexts = (v) => Array.isArray(v) && v.length > 0 && v.every((line) => exactly(line, 'text') && isText(line.text));

const isBudget = (b) => exactly(b, 'resourceName', 'amountMicros', 'deliveryMethod', 'explicitlyShared') && isMicros(b.amountMicros) && b.deliveryMethod === 'STANDARD' && b.explicitlyShared === false;
// Google Search only (search partners are the file's choice), never the content network.
const isNetworks = (n) => exactly(n, 'targetGoogleSearch', 'targetSearchNetwork', 'targetContentNetwork') && n.targetGoogleSearch === true && typeof n.targetSearchNetwork === 'boolean' && n.targetContentNetwork === false;
// An exact list of fields again, with one way of bidding, so the campaign can't point at anything else in the account.
const isCampaign = (c) => {
  const bidding = ['targetSpend', 'maximizeConversions'].filter((field) => field in c);
  return (
    bidding.length === 1 &&
    exactly(c, 'resourceName', 'name', 'status', 'advertisingChannelType', 'campaignBudget', 'networkSettings', 'containsEuPoliticalAdvertising', ...bidding) &&
    (exactly(c[bidding[0]]) || (exactly(c.targetSpend, 'cpcBidCeilingMicros') && isMicros(c.targetSpend.cpcBidCeilingMicros))) &&
    isText(c.name) && c.status === 'PAUSED' && c.advertisingChannelType === 'SEARCH' && isNetworks(c.networkSettings) &&
    ['CONTAINS_EU_POLITICAL_ADVERTISING', 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'].includes(c.containsEuPoliticalAdvertising)
  );
};
const isKeyword = (k) => exactly(k, 'text', 'matchType') && isText(k.text) && MATCHES.includes(k.matchType);
// What each targeting item must look like. An exact list of fields, so a location, language or keyword can't be turned
// into its opposite with "negative". Google sets "type" itself (it is read-only), so it is refused as well.
const isTargeting = (c) =>
  (exactly(c, 'campaign', 'location') && exactly(c.location, 'geoTargetConstant') && /^geoTargetConstants\/\d+$/.test(c.location.geoTargetConstant)) ||
  (exactly(c, 'campaign', 'language') && exactly(c.language, 'languageConstant') && /^languageConstants\/\d+$/.test(c.language.languageConstant)) ||
  (exactly(c, 'campaign', 'negative', 'keyword') && c.negative === true && isKeyword(c.keyword));
const isGroupKeyword = (c) => exactly(c, 'adGroup', 'status', 'keyword') && c.status === 'ENABLED' && isKeyword(c.keyword);
const isAd = (ad) => {
  const text = ad?.responsiveSearchAd;
  return exactly(ad, 'finalUrls', 'responsiveSearchAd') && isUrls(ad.finalUrls) && allowing(text, ['headlines', 'descriptions'], ['path1', 'path2']) && isTexts(text.headlines) && isTexts(text.descriptions) && ['path1', 'path2'].every((path) => !(path in text) || isText(text[path]));
};
/** SITELINK or CALLOUT, or undefined for any other asset. */
const assetType = (a) => {
  if (exactly(a, 'resourceName', 'finalUrls', 'sitelinkAsset') && isUrls(a.finalUrls) && allowing(a.sitelinkAsset, ['linkText'], ['description1', 'description2']) && Object.values(a.sitelinkAsset).every(isText)) return 'SITELINK';
  if (exactly(a, 'resourceName', 'calloutAsset') && exactly(a.calloutAsset, 'calloutText') && isText(a.calloutAsset.calloutText)) return 'CALLOUT';
  return undefined;
};

/** Refuses everything except a request that creates one paused campaign, and only things that belong to it. */
export function assertPausedCreate(url, body) {
  const need = (ok) => {
    if (!ok) throw new AdsError('refused to send a request that does more than create one paused campaign');
  };
  const customer = /^https:\/\/googleads\.googleapis\.com\/v\d+\/customers\/(\d{10})\/googleAds:mutate$/.exec(url)?.[1];
  need(customer && isObject(body) && Object.keys(body).sort().join() === 'mutateOperations,partialFailure,validateOnly');
  need(body.validateOnly === false && body.partialFailure === false && Array.isArray(body.mutateOperations));

  const items = Object.fromEntries(CREATABLE.map((kind) => [kind, []]));
  for (const operation of body.mutateOperations) {
    need(isObject(operation) && Object.keys(operation).length === 1);
    const [[key, action]] = Object.entries(operation);
    const kind = CREATABLE.find((k) => key === `${k}Operation`);
    need(kind && isObject(action) && Object.keys(action).join() === 'create' && isObject(action.create));
    items[kind].push(action.create);
  }
  // New things are named with negative numbers, so a name can never be that of something in the account.
  const names = (kind, collection) => {
    const all = items[kind].map((item) => item.resourceName);
    need(all.every((name) => new RegExp(`^customers/${customer}/${collection}/-\\d+$`).test(name)) && new Set(all).size === all.length);
    return all;
  };
  const budgets = names('campaignBudget', 'campaignBudgets');
  const campaigns = names('campaign', 'campaigns');
  const groups = names('adGroup', 'adGroups');
  const assets = names('asset', 'assets');
  need(budgets.length === 1 && isBudget(items.campaignBudget[0]));
  need(campaigns.length === 1 && isCampaign(items.campaign[0]) && items.campaign[0].campaignBudget === budgets[0]);
  // Without a location or a language, a campaign is shown everywhere.
  need(['location', 'language'].every((field) => items.campaignCriterion.some((c) => field in c)));
  need(items.campaignCriterion.every((c) => c.campaign === campaigns[0] && isTargeting(c)));
  need(items.adGroup.every((g) => g.campaign === campaigns[0] && exactly(g, 'resourceName', 'campaign', 'name', 'type', 'status') && isText(g.name) && g.type === 'SEARCH_STANDARD' && g.status === 'ENABLED'));
  need(items.adGroupCriterion.every((c) => groups.includes(c.adGroup) && isGroupKeyword(c)));
  need(items.adGroupAd.every((a) => groups.includes(a.adGroup) && exactly(a, 'adGroup', 'status', 'ad') && a.status === 'ENABLED' && isAd(a.ad)));
  const types = new Map(items.asset.map((a) => [a.resourceName, assetType(a)]));
  need([...types.values()].every(Boolean));
  need(items.campaignAsset.every((link) => exactly(link, 'campaign', 'asset', 'fieldType') && link.campaign === campaigns[0] && types.has(link.asset) && link.fieldType === types.get(link.asset)));
  need(assets.every((asset) => items.campaignAsset.some((link) => link.asset === asset)));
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

/** Sends requests to one account, each only after `guard` has allowed it. */
function connection({ customerId, loginCustomerId, token, fetchImpl = fetch }, guard) {
  if (!/^\d{10}$/.test(customerId ?? '')) throw new AdsError('the account number setting is missing or is not 10 digits');
  if (loginCustomerId && !/^\d{10}$/.test(loginCustomerId)) throw new AdsError('the manager account number setting is not 10 digits');
  const headers = { Authorization: `Bearer ${token}`, ...(loginCustomerId ? { 'login-customer-id': loginCustomerId } : {}) };
  return (step, action, body) => {
    const url = `${ADS_HOST}/${API_VERSION}/customers/${customerId}/googleAds:${action}`;
    guard(url, body);
    return post(fetchImpl, step, url, { headers, body });
  };
}

/** Google's errors, each with the change it points at, if it points at one. */
const findings = (errors, operations) =>
  errors.map((e) => (pointsAt(e, operations) ? { code: e.code, operation: e.path[0].index, path: e.path.slice(1) } : { code: e.code, path: [] }));
const pointsAt = (e, operations) => e.path[0]?.field === 'mutateOperations' && e.path[0].index >= 0 && e.path[0].index < operations.length;

/** A client for one account, with only `search` and `validate`. */
export function adsClient(options) {
  const send = connection(options, assertHarmless);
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
      if (status !== 400 || !errors?.some((e) => pointsAt(e, operations))) throw refusal(step, status, data);
      return findings(errors, operations);
    },
  };
}

/** A client for one account that can only create one new, paused campaign. */
export function adsCreator(options) {
  const send = connection(options, assertPausedCreate);
  return {
    /**
     * Sends the request once, never again. Returns { outcome: 'created' }, { outcome: 'refused', errors }, or
     * { outcome: 'unknown' } when Google may or may not have acted. Throws only if nothing was sent.
     */
    async create(operations) {
      const body = { mutateOperations: operations, partialFailure: false, validateOnly: false };
      let answer;
      let sending;
      try {
        sending = send('creation', 'mutate', body); // the guard throws here, before anything is sent
      } catch (error) {
        throw error instanceof AdsError ? error : new AdsError('the request could not be prepared');
      }
      try {
        answer = await sending;
      } catch {
        return { outcome: 'unknown' };
      }
      const { ok, status, data } = answer;
      if (ok) {
        const results = data?.mutateOperationResponses;
        const named = (r) => isObject(r) && Object.values(r).some((v) => typeof v?.resourceName === 'string' && v.resourceName !== '');
        const complete = !data?.error && !data?.partialFailureError && Array.isArray(results) && results.length === operations.length && results.every(named);
        return { outcome: complete ? 'created' : 'unknown' };
      }
      const errors = readErrors(data);
      return status >= 400 && status < 500 && errors ? { outcome: 'refused', errors: findings(errors, operations) } : { outcome: 'unknown' };
    },
  };
}
