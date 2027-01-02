// T-117, T-119, T-129: compares one campaign with the Google Ads account, and works out the requests that would create it.
// Shared by the GitHub check (scripts/ads-check.mjs) and the staff ads page (lib/staff/ads/), so it uses nothing that only
// Node has. Messages hold only the campaign's own values, fixed words and Google's error codes: the check's log is public.
import { AdsError } from './ads-client.mjs';
import { keywordKey, LANGUAGES, LOCATIONS, MATCH_TYPES, micros, STRATEGIES } from './ads-rules.mjs';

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
export async function findCampaign(client, name) {
  const rows = await client.search('campaign names', "SELECT campaign.resource_name, campaign.name FROM campaign WHERE campaign.status != 'REMOVED'");
  if (rows.some((r) => typeof r.campaign?.name !== 'string')) throw new AdsError('campaign names: the answer was incomplete');
  const matches = rows.filter((r) => r.campaign.name === name);
  if (matches.length > 1) throw Object.assign(new AdsError("more than one campaign in the account has this file's campaign name; rename one of them in Google Ads first"), { several: true });
  return matches.length ? idOf(matches[0].campaign.resourceName, 'campaigns') : null;
}

export async function readAccountCampaign(client, id) {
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

/** Proves that this is the right kind of account before anything else is asked of it. */
export async function checkAccountKind(client, { live, currency }) {
  const customers = await client.search('account', 'SELECT customer.test_account, customer.manager, customer.currency_code FROM customer');
  const customer = customers[0]?.customer;
  if (customers.length !== 1 || typeof customer?.currencyCode !== 'string') throw new AdsError('account: the answer was incomplete');
  // Google leaves out a false value in some answers, so only "true" counts as a test account.
  if ((customer.testAccount === true) === live) throw new AdsError(live ? 'this is a test account, not the live one' : 'this is not a test account; nothing was compared');
  if (customer.manager === true) throw new AdsError('this is a manager account; use the number of the advertising account under it');
  if (customer.currencyCode !== currency) throw new AdsError(`the account does not use ${currency}, so the file's amounts would mean something else`);
}

/** The items that a person would count: linking a sitelink or callout to the campaign is not a separate one. */
export const newItems = (operations) => operations.filter((o) => Object.values(o.request)[0].create && !o.request.campaignAssetOperation);
export const refusedLines = (errors, operations) => [`(${errors.length === 1 ? '1 problem' : `${errors.length} problems`}):`, ...errors.map((e) => `- ${describeError(e, operations)}`)];

/** Looks for the campaign after the request was sent. Never throws: whatever goes wrong here, the request was still sent. */
export async function readBack(client, file, customerId) {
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
