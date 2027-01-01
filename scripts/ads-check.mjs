#!/usr/bin/env node
// T-117 (#254): compares one campaign file with the Google Ads account, and asks Google whether the changes would be
// accepted. A check changes nothing: its client can only read, or validate.
// T-119 (#260): with ADS_ACTION=create, creates the campaign in the file, paused, if the account has none by that name.
// It never changes, switches on or removes anything that exists.
//
//   node scripts/ads-check.mjs --files   checks every campaign file, without network access (part of `npm run check`)
//   node scripts/ads-check.mjs --show    shows one campaign file for the person who approves the run; no secrets or network
//   node scripts/ads-check.mjs           checks one file against the account, or creates its campaign; run by .github/workflows/google-ads-check.yml
//
// THE OUTPUT IS PUBLIC. It may hold only: values from the campaign file (already public), fixed messages, counts of
// the file's own items, and Google's error codes. For anything read from the account it says that a field differs,
// never the account's value. Setup and use: docs/GOOGLE-ADS-SETUP.md.
import { appendFileSync, existsSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { adsClient, adsCreator, AdsError, signIn } from './lib/ads-client.mjs';
import { CAMPAIGN_DIR, CampaignError, keywordKey, LANGUAGES, LOCATIONS, MATCH_TYPES, micros, readCampaign, STRATEGIES } from './lib/ads-campaign.mjs';

const say = (value) => JSON.stringify(value);
const FIELD_TYPES = { sitelink: 'SITELINK', callout: 'CALLOUT' };

// ---------------------------------------------------------------------------------------------------------------
// Reading the account

const RESOURCE = /^customers\/\d+\/(campaigns|campaignBudgets|adGroups)\/(\d+)$/;
/** The numeric ID in a resource name. Queries are built only from these, never from text. */
function idOf(resourceName, kind) {
  const m = RESOURCE.exec(resourceName ?? '');
  if (m?.[1] !== kind) throw new AdsError('the account: the answer was incomplete');
  return m[2];
}

/** The one campaign with exactly this name, or null. Removed campaigns don't count; two matches is an error. */
async function findCampaign(client, name) {
  const rows = await client.search('campaign names', "SELECT campaign.resource_name, campaign.name FROM campaign WHERE campaign.status != 'REMOVED'");
  if (rows.some((r) => typeof r.campaign?.name !== 'string')) throw new AdsError('campaign names: the answer was incomplete');
  const matches = rows.filter((r) => r.campaign.name === name);
  if (matches.length > 1) throw Object.assign(new AdsError("more than one campaign in the account has this file's campaign name; rename one of them in Google Ads first"), { several: true });
  return matches.length ? idOf(matches[0].campaign.resourceName, 'campaigns') : null;
}

async function readAccountCampaign(client, id) {
  const [details, criteria, groups, keywords, ads, assets] = [
    await client.search(
      'campaign settings',
      `SELECT campaign.resource_name, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.bidding_strategy, campaign.target_spend.cpc_bid_ceiling_micros, campaign.maximize_conversions.target_cpa_micros, campaign.contains_eu_political_advertising, campaign.network_settings.target_google_search, campaign.network_settings.target_search_network, campaign.network_settings.target_content_network, campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, campaign_budget.period FROM campaign WHERE campaign.id = ${id}`,
    ),
    await client.search(
      'campaign targeting',
      `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant, campaign_criterion.keyword.text, campaign_criterion.keyword.match_type FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type IN ('LOCATION', 'LANGUAGE', 'KEYWORD') AND campaign_criterion.status != 'REMOVED'`,
    ),
    await client.search('ad groups', `SELECT ad_group.resource_name, ad_group.name FROM ad_group WHERE campaign.id = ${id} AND ad_group.status != 'REMOVED'`),
    await client.search(
      'keywords',
      `SELECT ad_group.resource_name, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type FROM ad_group_criterion WHERE campaign.id = ${id} AND ad_group.status != 'REMOVED' AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.negative = FALSE AND ad_group_criterion.status != 'REMOVED'`,
    ),
    await client.search(
      'ads',
      `SELECT ad_group.resource_name, ad_group_ad.ad.final_urls, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ad_group_ad.ad.responsive_search_ad.path1, ad_group_ad.ad.responsive_search_ad.path2 FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group.status != 'REMOVED' AND ad_group_ad.status != 'REMOVED' AND ad_group_ad.ad.type = 'RESPONSIVE_SEARCH_AD'`,
    ),
    // For this kind of item Google refuses a condition on a field that is not selected too (seen on the test account, #260).
    await client.search(
      'sitelinks and callouts',
      `SELECT campaign.id, campaign_asset.status, campaign_asset.field_type, asset.final_urls, asset.sitelink_asset.link_text, asset.sitelink_asset.description1, asset.sitelink_asset.description2, asset.callout_asset.callout_text FROM campaign_asset WHERE campaign.id = ${id} AND campaign_asset.field_type IN ('SITELINK', 'CALLOUT') AND campaign_asset.status != 'REMOVED'`,
    ),
  ];
  const campaign = details[0]?.campaign;
  const budget = details[0]?.campaignBudget;
  // A row without the parts that are compared would look like something missing from the account, so it is a failure.
  const whole = (step, rows, ok) => {
    if (!rows.every(ok)) throw new AdsError(`${step}: the answer was incomplete`);
  };
  const text = (v) => typeof v === 'string' && v !== '';
  const texts = (v) => Array.isArray(v) && v.length > 0 && v.every((t) => text(t?.text));
  const keyword = (k) => text(k?.text) && Object.values(MATCH_TYPES).includes(k.matchType);
  const amountNeeded = budget?.explicitlyShared !== true && (budget?.period ?? 'DAILY') === 'DAILY';
  whole('campaign settings', details, () => details.length === 1 && text(campaign?.resourceName) && text(campaign.advertisingChannelType) && text(campaign.biddingStrategyType) && text(budget?.resourceName) && (!amountNeeded || /^\d+$/.test(budget.amountMicros ?? '')));
  if (!details.length) throw new AdsError('campaign settings: the answer was incomplete');
  whole('campaign targeting', criteria, ({ campaignCriterion: c }) => (c?.type === 'LOCATION' && text(c.location?.geoTargetConstant)) || (c?.type === 'LANGUAGE' && text(c.language?.languageConstant)) || (c?.type === 'KEYWORD' && keyword(c.keyword)));
  whole('ad groups', groups, ({ adGroup: g }) => text(g?.name) && text(g.resourceName));
  whole('keywords', keywords, (r) => text(r.adGroup?.resourceName) && keyword(r.adGroupCriterion?.keyword));
  whole('ads', ads, (r) => text(r.adGroup?.resourceName) && text(r.adGroupAd?.ad?.finalUrls?.[0]) && texts(r.adGroupAd.ad.responsiveSearchAd?.headlines) && texts(r.adGroupAd.ad.responsiveSearchAd.descriptions));
  whole('sitelinks and callouts', assets, ({ campaignAsset: link, asset }) => (link?.fieldType === 'SITELINK' && text(asset?.sitelinkAsset?.linkText) && text(asset.finalUrls?.[0])) || (link?.fieldType === 'CALLOUT' && text(asset?.calloutAsset?.calloutText)));
  return { campaign, budget, criteria, groups, keywords, ads, assets };
}

// ---------------------------------------------------------------------------------------------------------------
// One key per item, so the file and the account can be compared

const matchName = (type) => Object.keys(MATCH_TYPES).find((k) => MATCH_TYPES[k] === type);
const accountKeyword = (keyword) => keywordKey({ text: String(keyword?.text ?? ''), match: matchName(keyword?.matchType) });
const sitelinkKey = (s) => JSON.stringify([s.text, s.description1 ?? '', s.description2 ?? '', s.url]);
const adKey = (ad) => JSON.stringify([[...ad.headlines].sort(), [...ad.descriptions].sort(), ad.path1 ?? '', ad.path2 ?? '', ad.url]);
const accountAd = ({ ad } = {}) => ({
  headlines: (ad?.responsiveSearchAd?.headlines ?? []).map((h) => String(h?.text)),
  descriptions: (ad?.responsiveSearchAd?.descriptions ?? []).map((d) => String(d?.text)),
  path1: ad?.responsiveSearchAd?.path1,
  path2: ad?.responsiveSearchAd?.path2,
  url: ad?.finalUrls?.[0],
});
const accountSitelink = ({ asset } = {}) => ({ text: asset?.sitelinkAsset?.linkText, description1: asset?.sitelinkAsset?.description1, description2: asset?.sitelinkAsset?.description2, url: asset?.finalUrls?.[0] });

// ---------------------------------------------------------------------------------------------------------------
// The plan: what would be created or changed, and the matching requests

/**
 * Works out the changes. `account` is null when the campaign isn't in the account yet.
 * Returns { operations: [{ label, request }], differs: [...], notes: [...] }. Labels hold only the file's own values.
 * Nothing here ever removes anything, or sets the status of anything that exists already.
 */
export function plan(file, account, customerId) {
  const operations = [];
  const differs = [];
  const notes = [];
  let temporary = 0;
  // Google's way of naming something that a later step in the same request refers to: a negative number.
  const newName = (kind) => `customers/${customerId}/${kind}/${(temporary -= 1)}`;
  const add = (label, request) => operations.push({ label, request });

  const bidding = {
    [file.bidding.strategy === 'maximize-clicks' ? 'targetSpend' : 'maximizeConversions']: file.bidding.maxCpc ? { cpcBidCeilingMicros: micros(file.bidding.maxCpc) } : {},
  };
  const declaration = file.euPoliticalAds ? 'CONTAINS_EU_POLITICAL_ADVERTISING' : 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING';
  const networks = { targetGoogleSearch: true, targetSearchNetwork: file.searchPartners, targetContentNetwork: false };
  const budgetText = `budget ${file.budget.currency} ${file.budget.dailyAmount.toFixed(2)} a day`;
  const biddingText = `bidding ${file.bidding.strategy}${file.bidding.maxCpc ? `, at most ${file.budget.currency} ${file.bidding.maxCpc.toFixed(2)} a click` : ''}`;

  let campaign;
  if (!account) {
    const budget = newName('campaignBudgets');
    campaign = newName('campaigns');
    add(budgetText, { campaignBudgetOperation: { create: { resourceName: budget, amountMicros: micros(file.budget.dailyAmount), deliveryMethod: 'STANDARD', explicitlyShared: false } } });
    add(`campaign ${say(file.name)}, paused, with ${biddingText}`, {
      campaignOperation: {
        create: { resourceName: campaign, name: file.name, status: 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: budget, networkSettings: networks, containsEuPoliticalAdvertising: declaration, ...bidding },
      },
    });
  } else {
    const live = account.campaign;
    campaign = live.resourceName;
    if (live.advertisingChannelType !== 'SEARCH') throw new AdsError('the campaign with this name in the account is not a Search campaign, so it can\'t be compared');

    const period = account.budget.period ?? 'DAILY';
    if (period !== 'DAILY' || account.budget.explicitlyShared === true) {
      notes.push('The campaign in the account shares its budget or has no daily budget. The budget was not compared, and no change to it is proposed.');
    } else if (String(account.budget.amountMicros) !== micros(file.budget.dailyAmount)) {
      differs.push(`budget: the file says ${file.budget.currency} ${file.budget.dailyAmount.toFixed(2)} a day; the account's is different`);
      add(budgetText, { campaignBudgetOperation: { update: { resourceName: account.budget.resourceName, amountMicros: micros(file.budget.dailyAmount) }, updateMask: 'amountMicros' } });
    }

    const update = { resourceName: campaign };
    const mask = [];
    const ceiling = file.bidding.maxCpc ? micros(file.bidding.maxCpc) : '0';
    const liveCeiling = String(live.targetSpend?.cpcBidCeilingMicros ?? '0');
    const liveTarget = String(live.maximizeConversions?.targetCpaMicros ?? '0'); // a file can't set one
    if (live.biddingStrategy) {
      notes.push('The campaign in the account uses a shared bidding strategy. The bidding was not compared, and no change to it is proposed.');
    } else if (live.biddingStrategyType !== STRATEGIES[file.bidding.strategy] || (file.bidding.strategy === 'maximize-clicks' ? liveCeiling !== ceiling : liveTarget !== '0')) {
      differs.push(`bidding: the file says ${biddingText.replace(/^bidding /, '')}; the account's is different`);
      Object.assign(update, bidding);
      mask.push(file.bidding.strategy === 'maximize-clicks' ? 'targetSpend.cpcBidCeilingMicros' : 'maximizeConversions.targetCpaMicros');
    }
    const liveNetworks = live.networkSettings ?? {};
    if (Object.entries(networks).some(([k, v]) => (liveNetworks[k] ?? false) !== v)) {
      differs.push(`networks: the file says Google Search ${file.searchPartners ? 'and search partners' : 'only'}; the account's are different`);
      update.networkSettings = networks;
      mask.push(...Object.keys(networks).map((k) => `networkSettings.${k}`));
    }
    if (live.containsEuPoliticalAdvertising !== declaration) {
      differs.push(`EU political ads declaration: the file says ${file.euPoliticalAds ? 'yes' : 'no'}; the account's is different`);
      update.containsEuPoliticalAdvertising = declaration;
      mask.push('containsEuPoliticalAdvertising');
    }
    if (mask.length) add(`settings of campaign ${say(file.name)}`, { campaignOperation: { update, updateMask: mask.join(',') } });
  }

  /** Adds each of the file's items that the account doesn't have. Says so, without detail, if the account has others. */
  const compare = (what, wanted, existing, keyOf, build) => {
    const have = new Set(existing);
    const want = new Set(wanted.map(keyOf));
    for (const item of wanted) if (!have.has(keyOf(item))) build(item);
    if ([...have].some((key) => !want.has(key))) notes.push(`The account has ${what} that are not in the file. They are left alone.`);
  };
  const criteria = account?.criteria ?? [];
  const ofType = (type) => criteria.filter((r) => r.campaignCriterion?.type === type).map((r) => r.campaignCriterion);
  const target = (label, criterion) => add(label, { campaignCriterionOperation: { create: { campaign, ...criterion } } });

  compare('locations', file.locations, ofType('LOCATION').map((c) => `${c.negative === true}|${c.location?.geoTargetConstant}`), (l) => `false|${LOCATIONS[l]}`, (l) => target(`location ${l}`, { location: { geoTargetConstant: LOCATIONS[l] } }));
  compare('languages', file.languages, ofType('LANGUAGE').map((c) => c.language?.languageConstant), (l) => LANGUAGES[l], (l) => target(`language ${l}`, { language: { languageConstant: LANGUAGES[l] } }));
  compare('negative keywords', file.negativeKeywords, ofType('KEYWORD').map((c) => accountKeyword(c.keyword)), keywordKey, (k) =>
    target(`negative keyword ${say(k.text)} (${k.match})`, { negative: true, keyword: { text: k.text, matchType: MATCH_TYPES[k.match] } }),
  );

  const liveGroups = account?.groups ?? [];
  if (liveGroups.some((r) => !file.adGroups.some((g) => g.name === r.adGroup?.name))) notes.push('The account has ad groups that are not in the file. They are left alone.');
  for (const group of file.adGroups) {
    const at = `in ad group ${say(group.name)}`;
    const matches = liveGroups.filter((r) => r.adGroup?.name === group.name);
    if (matches.length > 1) throw new AdsError(`more than one ad group in the account has the name ${say(group.name)}; rename one of them in Google Ads first`);
    let adGroup = matches[0]?.adGroup.resourceName;
    if (!adGroup) {
      adGroup = newName('adGroups');
      add(`ad group ${say(group.name)}`, { adGroupOperation: { create: { resourceName: adGroup, campaign, name: group.name, type: 'SEARCH_STANDARD', status: 'ENABLED' } } });
    } else idOf(adGroup, 'adGroups');
    const here = (rows) => (rows ?? []).filter((r) => r.adGroup?.resourceName === adGroup);
    compare(`keywords ${at}`, group.keywords, here(account?.keywords).map((r) => accountKeyword(r.adGroupCriterion?.keyword)), keywordKey, (k) =>
      add(`keyword ${say(k.text)} (${k.match}) ${at}`, { adGroupCriterionOperation: { create: { adGroup, status: 'ENABLED', keyword: { text: k.text, matchType: MATCH_TYPES[k.match] } } } }),
    );
    const adNumber = new Map(group.ads.map((ad, i) => [ad, i + 1]));
    compare(`ads ${at}`, group.ads, here(account?.ads).map((r) => adKey(accountAd(r.adGroupAd))), adKey, (ad) =>
      add(`ad ${adNumber.get(ad)} ${at}`, {
        adGroupAdOperation: {
          create: {
            adGroup,
            status: 'ENABLED',
            ad: {
              finalUrls: [ad.url],
              responsiveSearchAd: { headlines: ad.headlines.map((text) => ({ text })), descriptions: ad.descriptions.map((text) => ({ text })), ...(ad.path1 ? { path1: ad.path1 } : {}), ...(ad.path2 ? { path2: ad.path2 } : {}) },
            },
          },
        },
      }),
    );
  }

  const liveAssets = (kind) => (account?.assets ?? []).filter((r) => r.campaignAsset?.fieldType === FIELD_TYPES[kind]);
  const attach = (kind, label, fields) => {
    const asset = newName('assets');
    add(label, { assetOperation: { create: { resourceName: asset, ...fields } } });
    add(`${label} (link to the campaign)`, { campaignAssetOperation: { create: { campaign, asset, fieldType: FIELD_TYPES[kind] } } });
  };
  compare('sitelinks', file.sitelinks, liveAssets('sitelink').map((r) => sitelinkKey(accountSitelink(r))), sitelinkKey, (s) =>
    attach('sitelink', `sitelink ${say(s.text)}`, { finalUrls: [s.url], sitelinkAsset: { linkText: s.text, ...(s.description1 ? { description1: s.description1, description2: s.description2 } : {}) } }),
  );
  compare('callouts', file.callouts, liveAssets('callout').map((r) => r.asset?.calloutAsset?.calloutText), (c) => c, (c) => attach('callout', `callout ${say(c)}`, { calloutAsset: { calloutText: c } }));

  return { operations, differs, notes };
}

// ---------------------------------------------------------------------------------------------------------------
// Google's errors, in plain words

const PLAIN = {
  'policyFindingError.POLICY_FINDING': "Google's ad policy check has a concern about this text or page",
  'policyViolationError.POLICY_ERROR': "this breaks one of Google's ad policies",
  'stringLengthError.TOO_LONG': 'the text is too long',
  'campaignError.DUPLICATE_CAMPAIGN_NAME': 'the account already has a campaign with this name',
  'biddingError.BIDDING_STRATEGY_NOT_AVAILABLE_FOR_ACCOUNT_TYPE': "this account can't use this kind of bidding",
  'campaignError.CONVERSION_TRACKING_NOT_ENABLED': 'this needs conversion tracking, which the account does not have',
  'criterionError.KEYWORD_HAS_INVALID_CHARS': 'the keyword has a character that Google does not accept',
  'urlFieldError.INVALID_FINAL_URL': 'Google does not accept this web address',
  'campaignBudgetError.MONEY_AMOUNT_TOO_LARGE': 'the budget is too large',
  'newResourceCreationError.TEMP_ID_RESOURCE_HAD_ERRORS': 'something this depends on has an error of its own',
};
const PARTS = { headlines: 'headline', descriptions: 'description', finalUrls: 'web address' };

export function describeError(error, operations) {
  const where = error.operation === undefined ? 'the request as a whole' : operations[error.operation].label;
  const part = error.path.find((p) => Object.hasOwn(PARTS, p.field));
  const detail = part ? `, ${PARTS[part.field]}${part.index === undefined || part.field === 'finalUrls' ? '' : ` ${part.index + 1}`}` : '';
  return `${where}${detail}: ${Object.hasOwn(PLAIN, error.code) ? PLAIN[error.code] : 'Google would not accept this'} (${error.code})`;
}

// ---------------------------------------------------------------------------------------------------------------
// The commands

/** The settings for the chosen account. The two sets never stand in for each other. */
export function readSettings(env) {
  if (env.ADS_ACTION !== 'check' && env.ADS_ACTION !== 'create') throw new AdsError('the action must be "check" or "create"');
  if (env.ADS_ACCOUNT !== 'test' && env.ADS_ACCOUNT !== 'live') throw new AdsError('the account must be "test" or "live"');
  const live = env.ADS_ACCOUNT === 'live';
  return {
    create: env.ADS_ACTION === 'create',
    live,
    file: env.ADS_FILE,
    provider: env.GOOGLE_ADS_WIF_PROVIDER,
    serviceAccount: live ? env.GOOGLE_ADS_LIVE_SERVICE_ACCOUNT : env.GOOGLE_ADS_TEST_SERVICE_ACCOUNT,
    customerId: live ? env.GOOGLE_ADS_LIVE_CUSTOMER_ID : env.GOOGLE_ADS_TEST_CUSTOMER_ID,
    loginCustomerId: live ? undefined : env.GOOGLE_ADS_TEST_MANAGER_ID,
    requestUrl: env.ACTIONS_ID_TOKEN_REQUEST_URL,
    requestToken: env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
  };
}

/** Everything in one campaign file, for the person who approves the run. No account, secret or network is used. */
export function showFile(env, dir) {
  const { create, live, file: name } = readSettings(env);
  const file = readCampaign(name, dir);
  const keyword = (k) => `  - ${say(k.text)} (${k.match})`;
  const { strategy, maxCpc } = file.bidding;
  const account = `${live ? 'LIVE' : 'test'} Google Ads account`;
  const lines = [
    ...(create
      ? [
          `To be approved: CREATE the campaign in ${name} in the ${account}, paused, with a budget of ${file.budget.currency} ${file.budget.dailyAmount.toFixed(2)} a day.`,
          'Approving runs two steps. Step 1, check: Google is asked whether it accepts the whole campaign. Step 2, create: only if it does, everything below is created.',
          'If step 1 fails, nothing is created. The campaign is paused, so its ads do not run and its budget is not spent until the Owner switches it on in Google Ads.',
          'If the account already has a campaign with this name, nothing is created or changed.',
        ]
      : [`To be approved: compare ${name} with the ${account}.`, 'Approving changes nothing in the account and publishes nothing. A new campaign is always proposed as paused.']),
    '',
    `Campaign: ${file.name}`,
    `Daily budget: ${file.budget.currency} ${file.budget.dailyAmount.toFixed(2)}`,
    `Bidding: ${strategy}${maxCpc === undefined ? ', with no limit on the price of a click' : `, at most ${file.budget.currency} ${maxCpc.toFixed(2)} a click`}`,
    `Shown on: Google Search${file.searchPartners ? ' and its search partners' : ' only'}`,
    `Locations: ${file.locations.join(', ')}`,
    `Languages: ${file.languages.join(', ')}`,
    `EU political advertising: ${file.euPoliticalAds ? 'yes' : 'no'}`,
  ];
  for (const group of file.adGroups) {
    lines.push('', `AD GROUP: ${group.name}`, `Keywords (${group.keywords.length}):`, ...group.keywords.map(keyword));
    group.ads.forEach((ad, i) => {
      const path = [ad.path1, ad.path2].filter(Boolean).map((p) => `/${p}`).join('');
      lines.push(`Ad ${i + 1}, which opens ${ad.url}${path ? ` and shows the path ${path}` : ''}`);
      lines.push(`  Headlines (${ad.headlines.length}):`, ...ad.headlines.map((h) => `  - ${h}`));
      lines.push(`  Descriptions (${ad.descriptions.length}):`, ...ad.descriptions.map((d) => `  - ${d}`));
    });
  }
  lines.push('', `SITELINKS (${file.sitelinks.length})`);
  for (const s of file.sitelinks) lines.push(`  - ${s.text}${s.description1 === undefined ? '' : `: ${s.description1} / ${s.description2}`}`, `    opens ${s.url}`);
  lines.push('', `CALLOUTS (${file.callouts.length})`, ...file.callouts.map((c) => `  - ${c}`));
  lines.push('', `NEVER SHOWN FOR (${file.negativeKeywords.length})`, ...file.negativeKeywords.map(keyword));
  return { ok: true, lines };
}

/** Reads the file, signs in, and proves that this is the right account for it. */
async function openAccount(env, { fetchImpl = fetch, dir } = {}) {
  const settings = readSettings(env);
  const file = readCampaign(settings.file, dir);
  const token = await signIn({ ...settings, fetchImpl });
  const client = adsClient({ ...settings, token, fetchImpl });

  const customers = await client.search('account', 'SELECT customer.test_account, customer.manager, customer.currency_code FROM customer');
  const customer = customers[0]?.customer;
  if (customers.length !== 1 || typeof customer?.currencyCode !== 'string') throw new AdsError('account: the answer was incomplete');
  // Google leaves out a false value in some answers, so only "true" counts as a test account.
  if ((customer.testAccount === true) === settings.live) throw new AdsError(settings.live ? 'this is a test account, not the live one' : 'this is not a test account; nothing was compared');
  if (customer.manager === true) throw new AdsError('this is a manager account; use the number of the advertising account under it');
  if (customer.currencyCode !== file.budget.currency) throw new AdsError(`the account does not use ${file.budget.currency}, so the file's amounts would mean something else`);
  return { settings, file, client, options: { ...settings, token, fetchImpl } };
}

/** The items that a person would count: linking a sitelink or callout to the campaign is not a separate one. */
const newItems = (operations) => operations.filter((o) => Object.values(o.request)[0].create && !o.request.campaignAssetOperation);
const refusedLines = (errors, operations) => [`(${errors.length === 1 ? '1 problem' : `${errors.length} problems`}):`, ...errors.map((e) => `- ${describeError(e, operations)}`)];

/** Compares one file with the account. Returns { ok, lines }. Throws AdsError or CampaignError if it can't finish. */
export async function checkAccount(env, options) {
  const { settings, file, client } = await openAccount(env, options);
  const id = await findCampaign(client, file.name);
  const { operations, differs, notes } = plan(file, id && (await readAccountCampaign(client, id)), settings.customerId);

  const lines = [`Campaign file ${settings.file}, compared with the ${settings.live ? 'live' : 'test'} account. Nothing was changed.`, ''];
  lines.push(id ? `The account has a campaign called ${say(file.name)}. Its status (on or paused) is not compared.` : `The account has no campaign called ${say(file.name)}. It would be created, paused.`);
  if (differs.length) lines.push('', 'These settings would change:', ...differs.map((d) => `- ${d}`));
  const created = newItems(operations);
  if (created.length) lines.push('', `These would be created (${created.length}):`, ...created.map((o) => `- ${o.label}`));
  if (!operations.length) lines.push('', notes.length ? 'No change is proposed. There was nothing to validate. See the notes below.' : 'Everything in the file is already in the account. There was nothing to validate.');
  if (notes.length) lines.push('', 'Also:', ...notes.map((n) => `- ${n}`));

  const errors = operations.length ? await client.validate(operations.map((o) => o.request)) : [];
  if (errors.length) {
    const [count, ...problems] = refusedLines(errors, operations);
    lines.push('', `Google would refuse this ${count}`, ...problems);
  }
  else if (operations.length) lines.push('', 'Google accepted these changes as valid, without making them.');
  if (id) lines.push('', 'Settings that a campaign file does not have, such as schedules and devices, were not compared.');
  lines.push('', 'Passing this check does not mean that Google will approve or show the ads, or that the pages they link to work.');
  return { ok: !errors.length, lines };
}

/** Looks for the campaign after the request was sent. Never throws: whatever goes wrong here, the request was still sent. */
async function readBack(client, file, customerId) {
  let there = null; // null: it could not be looked for
  const problems = []; // filled as soon as each is known, so that a later failure can't lose one
  try {
    const id = await findCampaign(client, file.name);
    there = id !== null;
    if (!there) return { there, problems: ['no campaign with this name was found'] };
    const rows = await client.search('campaign status', `SELECT campaign.status FROM campaign WHERE campaign.id = ${id}`);
    if (rows.length !== 1 || rows[0].campaign?.status !== 'PAUSED') problems.push('IT MAY NOT BE PAUSED. Pause it in Google Ads now');
    const { operations, differs, notes } = plan(file, await readAccountCampaign(client, id), customerId);
    if (operations.length || differs.length || notes.length) problems.push('it does not match the file exactly', ...differs, ...newItems(operations).map((o) => `missing: ${o.label}`), ...notes);
    return { there, problems };
  } catch (error) {
    problems.push(error instanceof AdsError ? error.message : 'an unexpected error (the details are not shown, because this log is public)');
    return { there: error?.several ? 'several' : there, problems };
  }
}

/**
 * Creates the campaign in one file, paused. Returns { ok, lines }. Throws AdsError or CampaignError only before anything
 * is sent, because main() then says that nothing was changed.
 */
export async function createCampaign(env, options) {
  const { settings, file, client, options: connection } = await openAccount(env, options);
  const account = `the ${settings.live ? 'live' : 'test'} account`;
  if (await findCampaign(client, file.name)) throw new AdsError(`the account already has a campaign called ${say(file.name)}. Creating never changes an existing campaign`);
  const { operations } = plan(file, null, settings.customerId);
  const requests = operations.map((o) => o.request);
  const problems = await client.validate(requests);
  if (problems.length) {
    const [count, ...rest] = refusedLines(problems, operations);
    return { ok: false, lines: [`Nothing was created in ${account}. Google would refuse this ${count}`, ...rest] };
  }

  const { outcome, errors } = await adsCreator(connection).create(requests);
  // From here on the request has been sent, so no message may say that nothing was changed.
  if (outcome === 'refused') {
    const [count, ...rest] = refusedLines(errors, operations);
    return { ok: false, lines: [`Google refused to create the campaign in ${account}, so nothing was created ${count}`, ...rest] };
  }
  const found = await readBack(client, file, settings.customerId);
  if (outcome === 'unknown') {
    const where = found.there === null ? 'It could not be looked for' : found.there === 'several' ? 'It is there more than once' : found.there ? 'It is there' : 'It was not there when checked, but it may still appear';
    return {
      ok: false,
      lines: [
        `The request to create campaign ${say(file.name)} in ${account} was sent, but Google gave no clear answer. It was not sent again.`,
        `${where}.`,
        ...(found.there === false ? [] : found.problems.map((p) => `- ${p}`)),
        '',
        'Look for the campaign in Google Ads before you start another run (docs/GOOGLE-ADS-SETUP.md §7).',
      ],
    };
  }
  const count = `Created in ${account}: campaign ${say(file.name)}, sent as paused, with everything in ${settings.file} (${newItems(operations).length} items).`;
  if (found.problems.length) {
    return { ok: false, lines: [count, '', 'But reading it back found a problem. Look at the campaign in Google Ads (docs/GOOGLE-ADS-SETUP.md §7):', ...found.problems.map((p) => `- ${p}`)] };
  }
  return {
    ok: true,
    lines: [
      'Step 1, check: Google accepted the whole campaign as valid.',
      `Step 2, create: ${count}`,
      'Reading it back shows that it is paused and matches the file.',
      '',
      'Its ads do not run until the Owner switches the campaign on in Google Ads.',
      'This does not mean that Google will approve or show the ads, or that the pages they link to work.',
    ],
  };
}

/** Checks every campaign file. Returns { ok, lines }. */
export function checkFiles(dir = CAMPAIGN_DIR) {
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => f !== 'README.md').sort() : [];
  const lines = [];
  const campaigns = new Map();
  let ok = true;
  const fail = (name, problem) => {
    ok = false;
    lines.push(`${name}: ${problem}`);
  };
  for (const name of names) {
    try {
      const campaign = readCampaign(name, dir);
      if (campaigns.has(campaign.name)) fail(name, `has the same campaign name as ${campaigns.get(campaign.name)}`);
      campaigns.set(campaign.name, name);
    } catch (error) {
      if (!(error instanceof CampaignError)) throw error;
      for (const problem of error.problems) fail(name, problem);
    }
  }
  if (ok) lines.push(names.length ? `Google Ads campaign files checked: ${names.length}. This does not check that the linked pages work or suit the ads.` : 'There are no Google Ads campaign files yet.');
  return { ok, lines };
}

/** Runs a command and returns the exit code. Only messages written in this repository are ever printed. */
export async function main(args, env, { print = console.log, ...options } = {}) {
  let result;
  try {
    if (args[0] === '--files') result = checkFiles(options.dir);
    else if (args[0] === '--show') result = showFile(env, options.dir);
    else if (env.ADS_ACTION === 'create') result = await createCampaign(env, options);
    else result = await checkAccount(env, options);
  } catch (error) {
    const problems = error instanceof CampaignError ? error.problems : [error instanceof AdsError ? error.message : 'an unexpected error (the details are not shown, because this log is public)'];
    result = { ok: false, lines: [`The ${env.ADS_ACTION === 'create' ? 'campaign could not be created' : 'check could not be completed'}. Nothing was changed.`, ...problems.map((p) => `- ${p}`)] };
  }
  for (const line of result.lines) print(line);
  if (env.GITHUB_STEP_SUMMARY && args[0] !== '--files') appendFileSync(env.GITHUB_STEP_SUMMARY, `~~~text\n${result.lines.join('\n')}\n~~~\n`);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
