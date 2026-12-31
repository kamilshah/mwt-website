// REQ-ADS-001 (T-117, #254): the campaign file rules, the comparison with the account, and the promise that nothing
// is changed and nothing from the account reaches the public log. Google is faked throughout; no network is used.
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { checkFiles, main, readSettings } from '../../scripts/ads-check.mjs';
import { API_VERSION, assertHarmless } from '../../scripts/lib/ads-client.mjs';
import { adLength, campaignProblems } from '../../scripts/lib/ads-campaign.mjs';

const SITE = 'https://mercywelfaretrust.com';
// Joined at run time, so that the privacy scan doesn't take made-up addresses for real emails.
const at = (before, after) => [before, after].join(String.fromCharCode(64));
// Made-up numbers and names that stand for private account details. None may ever be printed.
const CUSTOMER = '9988776655';
const MANAGER = '5544332211';
const SECRETS = [CUSTOMER, '998-877-6655', MANAGER, 'Old Appeal', 'PRIVATE', '77.77', '77770000', 'raw google text', 'oidc-token', 'federated-token', 'ads-token', 'request-token', 'robot', 'secret-project'];

const campaign = (change = {}) => ({
  name: 'Test campaign',
  budget: { dailyAmount: 10.5, currency: 'USD' },
  bidding: { strategy: 'maximize-clicks', maxCpc: 2 },
  searchPartners: false,
  languages: ['English'],
  locations: ['United Kingdom'],
  euPoliticalAds: false,
  negativeKeywords: [{ text: 'jobs', match: 'phrase' }],
  sitelinks: [{ text: 'Donate online', description1: 'First line', description2: 'Second line', url: `${SITE}/gift-aid-form` }],
  callouts: ['UK Registered Charity'],
  adGroups: [
    {
      name: 'General',
      keywords: [{ text: 'donate to charity', match: 'phrase' }, { text: 'uk charity', match: 'exact' }],
      ads: [{ headlines: ['Donate online', 'Mercy Welfare Trust', 'UK charity'], descriptions: ['First description.', 'Second description.'], path1: 'donate', url: `${SITE}/donate` }],
    },
  ],
  ...change,
});
/** A copy with one value changed, by path. */
function withValue(where, value) {
  const copy = structuredClone(campaign());
  const last = where.at(-1);
  const parent = where.slice(0, -1).reduce((o, k) => o[k], copy);
  if (value === undefined) delete parent[last];
  else parent[last] = value;
  return copy;
}

const dirs = [];
function folder(files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ads-test-'));
  dirs.push(dir);
  for (const [name, value] of Object.entries(files)) writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  return dir;
}
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('campaign file rules (REQ-ADS-001)', () => {
  it('accepts a complete file, and the smallest one', () => {
    assert.deepEqual(campaignProblems(campaign()), []);
    assert.deepEqual(campaignProblems(campaign({ negativeKeywords: [], sitelinks: [], callouts: [], bidding: { strategy: 'maximize-conversions' } })), []);
  });

  it('needs every field, and refuses unknown ones', () => {
    for (const field of Object.keys(campaign())) assert.match(campaignProblems(withValue([field], undefined)).join('\n'), new RegExp(`"${field}" is missing`), field);
    assert.match(campaignProblems(campaign({ note: 'x' })).join('\n'), /"note" is not a known field/);
    for (const value of [null, [], 'text', 1]) assert.notDeepEqual(campaignProblems(value), []);
  });

  it('never lets a file set a status, on a campaign or an ad group', () => {
    for (const status of ['enabled', 'ENABLED', 'paused']) assert.match(campaignProblems(campaign({ status })).join('\n'), /"status" can't be set: a new campaign is always paused/);
    assert.match(campaignProblems(withValue(['adGroups', 0, 'status'], 'enabled')).join('\n'), /"status" can't be set/);
  });

  const ad = ['adGroups', 0, 'ads', 0];
  const bad = {
    'a 31-character headline': [[...ad, 'headlines', 0], 'x'.repeat(31), /headline 1: is 31 characters; the most is 30/],
    'a 91-character description': [[...ad, 'descriptions', 1], 'x'.repeat(91), /description 2: is 91 characters; the most is 90/],
    'two headlines': [[...ad, 'headlines'], ['One', 'Two'], /needs 3 to 15, and has 2/],
    'a repeated headline': [[...ad, 'headlines'], ['One', 'Two', 'One'], /same entry is there twice/],
    'path2 without path1': [ad, { ...campaign().adGroups[0].ads[0], path1: undefined, path2: 'x' }, /path/],
    'a long path': [[...ad, 'path1'], 'x'.repeat(16), /most is 15/],
    'a long callout': [['callouts', 0], 'x'.repeat(26), /most is 25/],
    'one sitelink description': [['sitelinks', 0, 'description2'], undefined, /both descriptions or neither/],
    'a keyword of 11 words': [['adGroups', 0, 'keywords', 0, 'text'], 'a b c d e f g h i j k', /more than 10 words/],
    'an unknown match type': [['negativeKeywords', 0, 'match'], 'fuzzy', /must be one of: broad, phrase, exact/],
    'a built-in object name as a choice': [['locations'], ['constructor'], /must be one of: United Kingdom/],
    'a keyword that differs only in capitals': [['adGroups', 0, 'keywords', 1], { text: 'Donate to  Charity', match: 'phrase' }, /same entry is there twice/],
    'no keywords': [['adGroups', 0, 'keywords'], [], /needs at least 1/],
    'no location': [['locations'], [], /needs at least 1/],
    'a budget of nothing': [['budget', 'dailyAmount'], 0, /amount above zero/],
    'a negative budget': [['budget', 'dailyAmount'], -1, /amount above zero/],
    'a budget in words': [['budget', 'dailyAmount'], '10', /amount above zero/],
    'a budget with three decimal places': [['budget', 'dailyAmount'], 1.005, /two decimal places/],
    'no currency': [['budget', 'currency'], undefined, /"currency" is missing/],
    'a click limit with the wrong bidding': [['bidding'], { strategy: 'maximize-conversions', maxCpc: 1 }, /only works with maximize-clicks/],
    'an unanswered political ads declaration': [['euPoliticalAds'], 'no', /must be true or false/],
    'a line break that could write its own log line': [['name'], 'Good\n::error::bad', /invisible or control character/],
    'an invisible direction character': [['name'], 'Good\u202e', /invisible or control character/],
    'a missing list': [['callouts'], 'text', /must be a list/],
  };
  for (const [name, [where, value, expected]] of Object.entries(bad)) {
    it(`refuses ${name}`, () => assert.match(campaignProblems(withValue(where, value)).join('\n'), expected));
  }

  it('refuses two ad groups with one name', () => {
    assert.match(campaignProblems(campaign({ adGroups: [campaign().adGroups[0], campaign().adGroups[0]] })).join('\n'), /ad group names: the same entry/);
  });

  it('counts full-width characters as two, as Google does', () => {
    assert.equal(adLength('abc'), 3);
    assert.equal(adLength('慈善'), 4);
    assert.equal(adLength('éèê'), 3);
  });

  it('accepts links only to exactly the charity’s own site over HTTPS', () => {
    const problems = (url) => campaignProblems(withValue([...ad, 'url'], url)).join('\n');
    for (const url of [SITE, `${SITE}/`, `${SITE}/zakat/`, `${SITE}/donate?fund=zakat#top`]) assert.equal(problems(url), '', url);
    for (const url of [
      `${SITE}.example/`,
      `${SITE}.example`,
      at(SITE, 'evil.example/'),
      `https://www.mercywelfaretrust.com/`,
      `https://mercywelfaretrust.com:8443/`,
      at('https://user', 'mercywelfaretrust.com/'),
      'http://mercywelfaretrust.com/',
      'https:mercywelfaretrust.com/',
      at('https://mercywelfaretrust.com\\', 'evil.example/'),
      'https://evil.example/https://mercywelfaretrust.com/',
      '//mercywelfaretrust.com/',
      '/donate',
      'javascript:alert(1)',
    ]) {
      assert.match(problems(url), /ad 1 url/, url);
      assert.match(campaignProblems(withValue(['sitelinks', 0, 'url'], url)).join('\n'), /sitelink 1 url/, url);
    }
  });

  it('checks every file in a folder without any network, and names the file with a problem', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = () => assert.fail('no network');
    try {
      assert.deepEqual(checkFiles(folder({ 'one.json': campaign(), 'README.md': 'notes' })).ok, true);
      const broken = checkFiles(folder({ 'good.json': campaign(), 'bad.json': campaign({ callouts: ['x'.repeat(26)] }), 'broken.json': '{', 'twin.json': campaign(), 'Bad Name.json': campaign(), 'notes.txt': 'x' }));
      assert.equal(broken.ok, false);
      const text = broken.lines.join('\n');
      for (const expected of [/bad\.json: callout 1/, /broken\.json: it is not valid JSON/, /twin\.json: has the same campaign name as good\.json/, /Bad Name\.json: the file name/, /notes\.txt: the file name/]) assert.match(text, expected);
      assert.equal(checkFiles(path.join(os.tmpdir(), 'no-such-ads-folder')).ok, true);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('the campaign files in this repository are all valid', () => {
    const { ok, lines } = checkFiles();
    assert.ok(ok, lines.join('\n'));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A fake Google and GitHub

const ENV = {
  ADS_ACCOUNT: 'live',
  ADS_FILE: 'test.json',
  GOOGLE_ADS_WIF_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/github/providers/website',
  GOOGLE_ADS_LIVE_SERVICE_ACCOUNT: at('live-robot', 'secret-project.iam.gserviceaccount.com'),
  GOOGLE_ADS_TEST_SERVICE_ACCOUNT: at('test-robot', 'secret-project.iam.gserviceaccount.com'),
  GOOGLE_ADS_LIVE_CUSTOMER_ID: CUSTOMER,
  GOOGLE_ADS_TEST_CUSTOMER_ID: '1231231234',
  GOOGLE_ADS_TEST_MANAGER_ID: MANAGER,
  ACTIONS_ID_TOKEN_REQUEST_URL: 'https://github.example/token?v=1',
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token',
};
const LIVE = { customer: { testAccount: false, manager: false, currencyCode: 'USD' } };
const FIELD_MASK = 'campaign.name';
const res = (kind, id) => `customers/${CUSTOMER}/${kind}/${id}`;

/** The account as it would be if the test file had been created exactly, with its status set to `status`. */
function matching(status = 'ENABLED') {
  const adGroup = { resourceName: res('adGroups', 5), name: 'General' };
  const file = campaign();
  const type = { phrase: 'PHRASE', exact: 'EXACT' };
  return {
    names: [{ campaign: { resourceName: res('campaigns', 1), name: 'Test campaign' } }, { campaign: { resourceName: res('campaigns', 2), name: 'Old Appeal PRIVATE' } }],
    details: [
      {
        campaign: {
          resourceName: res('campaigns', 1),
          status,
          advertisingChannelType: 'SEARCH',
          biddingStrategyType: 'TARGET_SPEND',
          targetSpend: { cpcBidCeilingMicros: '2000000' },
          networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
          containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
        },
        campaignBudget: { resourceName: res('campaignBudgets', 3), amountMicros: '10500000', explicitlyShared: false, period: 'DAILY' },
      },
    ],
    criteria: [
      { campaignCriterion: { type: 'LOCATION', negative: false, location: { geoTargetConstant: 'geoTargetConstants/2826' } } },
      { campaignCriterion: { type: 'LANGUAGE', language: { languageConstant: 'languageConstants/1000' } } },
      { campaignCriterion: { type: 'KEYWORD', negative: true, keyword: { text: 'Jobs', matchType: 'PHRASE' } } },
    ],
    groups: [{ adGroup }],
    keywords: file.adGroups[0].keywords.map((k) => ({ adGroup, adGroupCriterion: { keyword: { text: k.text, matchType: type[k.match] } } })),
    ads: file.adGroups[0].ads.map((a) => ({
      adGroup,
      adGroupAd: { ad: { finalUrls: [a.url], responsiveSearchAd: { headlines: [...a.headlines].reverse().map((text) => ({ text })), descriptions: a.descriptions.map((text) => ({ text })), path1: a.path1 } } },
    })),
    assets: [
      { campaignAsset: { fieldType: 'SITELINK' }, asset: { finalUrls: [`${SITE}/gift-aid-form`], sitelinkAsset: { linkText: 'Donate online', description1: 'First line', description2: 'Second line' } } },
      { campaignAsset: { fieldType: 'CALLOUT' }, asset: { calloutAsset: { calloutText: 'UK Registered Charity' } } },
    ],
  };
}
const EMPTY = { names: [{ campaign: { resourceName: res('campaigns', 2), name: 'Old Appeal PRIVATE' } }] };

function kindOfQuery(query) {
  if (/FROM customer$/.test(query)) return 'customer';
  if (/FROM campaign WHERE campaign\.status/.test(query)) return 'names';
  if (/FROM campaign WHERE/.test(query)) return 'details';
  if (/FROM campaign_criterion /.test(query)) return 'criteria';
  if (/FROM ad_group WHERE/.test(query)) return 'groups';
  if (/FROM ad_group_criterion /.test(query)) return 'keywords';
  if (/FROM ad_group_ad /.test(query)) return 'ads';
  if (/FROM campaign_asset /.test(query)) return 'assets';
  return assert.fail(`unexpected query: ${query}`);
}

/** `override(step, body)` may return a Response, or throw, for any step. */
function fakeGoogle(account = EMPTY, override = () => undefined) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    const search = url.endsWith('googleAds:search');
    const step = url.startsWith('https://github.example') ? 'identity' : url.includes('sts.googleapis.com') ? 'exchange' : url.includes('iamcredentials') ? 'impersonate' : search ? kindOfQuery(body.query) : url.endsWith('googleAds:mutate') ? 'validate' : assert.fail(`unexpected request: ${url}`);
    requests.push({ step, url, body, headers: options.headers });
    const special = await override(step, body);
    if (special) return special;
    if (step === 'identity') return Response.json({ value: 'oidc-token' });
    if (step === 'exchange') return Response.json({ access_token: 'federated-token' });
    if (step === 'impersonate') return Response.json({ accessToken: 'ads-token' });
    if (step === 'validate') return Response.json({});
    const rows = step === 'customer' ? (account.customer ?? [LIVE]) : (account[step] ?? []);
    return Response.json(rows.length ? { results: rows, fieldMask: FIELD_MASK } : { fieldMask: FIELD_MASK });
  };
  return { fetchImpl, requests, steps: () => requests.map((r) => r.step) };
}

async function run({ google = fakeGoogle(), file = campaign(), env = {} } = {}) {
  const lines = [];
  const code = await main([], { ...ENV, ...env }, { fetchImpl: google.fetchImpl, dir: folder({ 'test.json': file }), print: (l) => lines.push(l) });
  const text = lines.join('\n');
  // Every run in this file doubles as a log test.
  for (const secret of SECRETS) assert.ok(!text.includes(secret), `the public log shows ${secret}`);
  return { code, text, lines, google };
}
const failure = (errors, status = 400) =>
  Response.json({ error: { code: status, message: `raw google text ${CUSTOMER}`, details: [{ '@type': 'x', errors, requestId: 'PRIVATE' }] } }, { status });
const errorAt = (index, code, ...rest) => ({ errorCode: code, message: `raw google text customers/${CUSTOMER}`, trigger: { stringValue: 'PRIVATE' }, location: { fieldPathElements: [{ fieldName: 'mutate_operations', index }, ...rest] } });

describe('comparing with the account (REQ-ADS-001)', () => {
  it('lists a new campaign and everything in it, always paused', async () => {
    const { code, text, google } = await run();
    assert.equal(code, 0);
    assert.match(text, /no campaign called "Test campaign"\. It would be created, paused\./);
    assert.match(text, /These would be created \(11\):/);
    for (const label of ['budget USD 10.50 a day', 'campaign "Test campaign", paused, with bidding maximize-clicks, at most USD 2.00 a click', 'location United Kingdom', 'language English', 'negative keyword "jobs" (phrase)', 'ad group "General"', 'keyword "uk charity" (exact) in ad group "General"', 'ad 1 in ad group "General"', 'sitelink "Donate online"', 'callout "UK Registered Charity"']) {
      assert.ok(text.includes(`- ${label}\n`), label);
    }
    assert.match(text, /does not mean that Google will approve or show the ads/);
    const operations = google.requests.at(-1).body.mutateOperations;
    const created = operations.map((o) => o.campaignOperation?.create).filter(Boolean);
    assert.equal(created.length, 1);
    assert.equal(created[0].status, 'PAUSED');
    assert.equal(created[0].containsEuPoliticalAdvertising, 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING');
    assert.equal(operations[0].campaignBudgetOperation.create.amountMicros, '10500000');
    assert.equal(operations[0].campaignBudgetOperation.create.explicitlyShared, false);
  });

  it('finds nothing to change when the account matches, whatever its status, and asks Google for nothing', async () => {
    for (const status of ['ENABLED', 'PAUSED']) {
      const { code, text, google } = await run({ google: fakeGoogle(matching(status)) });
      assert.equal(code, 0);
      assert.match(text, /Everything in the file is already in the account/);
      assert.match(text, /status \(on or paused\) is not compared/);
      assert.ok(!google.steps().includes('validate'));
    }
  });

  it('never proposes a status for something that exists, or removes anything', async () => {
    const file = campaign({ budget: { dailyAmount: 99, currency: 'USD' }, bidding: { strategy: 'maximize-conversions' }, searchPartners: true, euPoliticalAds: true, callouts: ['New callout'], negativeKeywords: [] });
    const { text, google } = await run({ google: fakeGoogle(matching()), file });
    const operations = google.requests.at(-1).body.mutateOperations;
    const updates = operations.flatMap((o) => Object.values(o)).filter((o) => o.update);
    assert.equal(updates.length, 2);
    for (const o of updates) {
      assert.ok(!('status' in o.update));
      assert.doesNotMatch(o.updateMask, /status/i);
    }
    assert.doesNotMatch(JSON.stringify(operations), /"remove"|PAUSED/);
    for (const expected of [/budget: the file says USD 99\.00 a day; the account's is different/, /bidding: the file says maximize-conversions; the account's is different/, /networks: the file says Google Search and search partners/, /political ads declaration: the file says yes/]) assert.match(text, expected);
    assert.match(text, /The account has negative keywords that are not in the file\. They are left alone\./);
    assert.match(text, /The account has callouts that are not in the file\. They are left alone\./);
  });

  it('says that a value differs without showing the account’s', async () => {
    const account = matching();
    account.details[0].campaignBudget.amountMicros = '77770000';
    account.details[0].campaign.targetSpend.cpcBidCeilingMicros = '77770000';
    account.keywords.push({ adGroup: account.groups[0].adGroup, adGroupCriterion: { keyword: { text: 'PRIVATE keyword', matchType: 'BROAD' } } });
    account.ads.push({ adGroup: account.groups[0].adGroup, adGroupAd: { ad: { finalUrls: ['https://PRIVATE.example'], responsiveSearchAd: { headlines: [{ text: 'PRIVATE' }], descriptions: [{ text: 'PRIVATE' }] } } } });
    account.groups.push({ adGroup: { resourceName: res('adGroups', 6), name: 'PRIVATE group' } });
    const { code, text } = await run({ google: fakeGoogle(account) });
    assert.equal(code, 0);
    assert.match(text, /budget: the file says USD 10\.50 a day; the account's is different/);
    assert.match(text, /bidding: the file says maximize-clicks, at most USD 2\.00 a click; the account's is different/);
    assert.match(text, /ad groups that are not in the file/);
    assert.match(text, /keywords in ad group "General" that are not in the file/);
    assert.match(text, /ads in ad group "General" that are not in the file/);
  });

  it('adds only what is missing, to the ad group that exists', async () => {
    const account = matching();
    account.keywords.pop();
    const { text, google } = await run({ google: fakeGoogle(account) });
    assert.match(text, /These would be created \(1\):\n- keyword "uk charity" \(exact\)/);
    assert.deepEqual(google.requests.at(-1).body.mutateOperations, [{ adGroupCriterionOperation: { create: { adGroup: res('adGroups', 5), status: 'ENABLED', keyword: { text: 'uk charity', matchType: 'EXACT' } } } }]);
  });

  it('leaves a shared or total budget alone', async () => {
    for (const change of [{ explicitlyShared: true }, { period: 'CUSTOM_PERIOD' }]) {
      const account = matching();
      Object.assign(account.details[0].campaignBudget, { amountMicros: '77770000' }, change);
      const { text, google } = await run({ google: fakeGoogle(account) });
      assert.match(text, /budget was not compared, and no change to it is proposed/);
      assert.ok(!google.steps().includes('validate'));
    }
  });

  it('notices a target cost per conversion, which a file can’t set, without showing it', async () => {
    const file = campaign({ bidding: { strategy: 'maximize-conversions' } });
    const account = (maximizeConversions) => {
      const a = matching();
      Object.assign(a.details[0].campaign, { biddingStrategyType: 'MAXIMIZE_CONVERSIONS', targetSpend: undefined, maximizeConversions });
      return a;
    };
    for (const none of [undefined, {}, { targetCpaMicros: '0' }]) assert.match((await run({ google: fakeGoogle(account(none)), file })).text, /Everything in the file is already in the account/);
    const { text, google } = await run({ google: fakeGoogle(account({ targetCpaMicros: '77770000' })), file });
    assert.match(text, /bidding: the file says maximize-conversions; the account's is different/);
    assert.deepEqual(google.requests.at(-1).body.mutateOperations, [{ campaignOperation: { update: { resourceName: res('campaigns', 1), maximizeConversions: {} }, updateMask: 'maximizeConversions.targetCpaMicros' } }]);
  });

  it('leaves a shared bidding strategy alone, and says it was not compared', async () => {
    const account = matching();
    Object.assign(account.details[0].campaign, { biddingStrategy: `customers/${CUSTOMER}/biddingStrategies/8`, biddingStrategyType: 'TARGET_ROAS' });
    const { text, google } = await run({ google: fakeGoogle(account) });
    assert.match(text, /shared bidding strategy\. The bidding was not compared, and no change to it is proposed/);
    assert.doesNotMatch(text, /Everything in the file is already/);
    assert.ok(!google.steps().includes('validate'));
  });

  it('matches the exact name only, and stops on duplicates', async () => {
    const similar = { names: [{ campaign: { resourceName: res('campaigns', 1), name: 'test campaign' } }] };
    assert.match((await run({ google: fakeGoogle(similar) })).text, /It would be created, paused/);
    const twice = matching();
    twice.names.push(twice.names[0]);
    const duplicate = await run({ google: fakeGoogle(twice) });
    assert.equal(duplicate.code, 1);
    assert.match(duplicate.text, /more than one campaign in the account has this file's campaign name/);
    const groups = matching();
    groups.groups.push({ adGroup: { resourceName: res('adGroups', 9), name: 'General' } });
    const twoGroups = await run({ google: fakeGoogle(groups) });
    assert.equal(twoGroups.code, 1);
    assert.match(twoGroups.text, /more than one ad group in the account has the name "General"/);
  });

  it('stops for another kind of campaign, account or currency, before proposing anything', async () => {
    const display = matching();
    display.details[0].campaign.advertisingChannelType = 'DISPLAY';
    const cases = [
      [display, {}, /not a Search campaign/],
      [{ customer: [{ customer: { ...LIVE.customer, testAccount: true } }] }, {}, /this is a test account, not the live one/],
      [{}, { ADS_ACCOUNT: 'test' }, /this is not a test account/],
      [{ customer: [{ customer: { ...LIVE.customer, manager: true } }] }, {}, /manager account/],
      [{ customer: [{ customer: { ...LIVE.customer, currencyCode: 'GBP' } }] }, {}, /does not use USD/],
    ];
    for (const [account, env, expected] of cases) {
      const { code, text, google } = await run({ google: fakeGoogle(account), env });
      assert.equal(code, 1);
      assert.match(text, expected);
      assert.ok(!google.steps().includes('validate'));
    }
  });

  it('reads every page of an answer', async () => {
    const google = fakeGoogle({}, (step, body) => {
      if (step !== 'names') return undefined;
      return Response.json(body.pageToken ? { results: matching().names, fieldMask: FIELD_MASK } : { results: EMPTY.names, fieldMask: FIELD_MASK, nextPageToken: 'next' });
    });
    await run({ google });
    assert.deepEqual(google.requests.filter((r) => r.step === 'names').map((r) => r.body.pageToken), [undefined, 'next']);
    assert.ok(google.steps().includes('details'), 'found on the second page');
  });
});

describe('nothing is ever changed (REQ-ADS-001)', () => {
  it('sends Google Ads only searches and validate-only requests, to the pinned version', async () => {
    const everything = campaign({ budget: { dailyAmount: 99, currency: 'USD' }, callouts: ['New callout'] });
    for (const google of [fakeGoogle(), fakeGoogle(matching())]) {
      await run({ google, file: everything });
      const ads = google.requests.filter((r) => r.url.includes('googleads.googleapis.com'));
      assert.ok(ads.length > 2);
      for (const { url, body } of ads) {
        assert.match(url, new RegExp(`^https://googleads\\.googleapis\\.com/${API_VERSION}/customers/${CUSTOMER}/googleAds:(search|mutate)$`));
        if (url.endsWith(':mutate')) assert.equal(body.validateOnly, true);
      }
    }
  });

  it('refuses any other request before it is sent', () => {
    const base = `https://googleads.googleapis.com/v26/customers/${CUSTOMER}`;
    assertHarmless(`${base}/googleAds:search`, { query: 'SELECT' });
    assertHarmless(`${base}/googleAds:mutate`, { mutateOperations: [], validateOnly: true, partialFailure: false });
    for (const [url, body] of [
      [`${base}/googleAds:mutate`, { mutateOperations: [], partialFailure: false }],
      [`${base}/googleAds:mutate`, { mutateOperations: [], validateOnly: false, partialFailure: false }],
      [`${base}/googleAds:mutate`, { mutateOperations: [], validateOnly: 'true', partialFailure: false }],
      [`${base}/googleAds:mutate?validateOnly=false`, { validateOnly: true, partialFailure: false }],
      [`${base}/campaigns:mutate`, { validateOnly: true, partialFailure: false }],
      [`${base}/batchJobs:mutate`, { validateOnly: true, partialFailure: false }],
      [`${base}/googleAds:search`, { query: 'SELECT', mutateOperations: [] }],
      ['https://evil.example/googleAds:search', { query: 'SELECT' }],
    ]) assert.throws(() => assertHarmless(url, body), /could change the account/, url);
  });

  it('keeps every request to Google Ads inside the one client, which checks each before sending', () => {
    const scripts = readdirSync('scripts', { recursive: true }).filter((f) => f.endsWith('.mjs'));
    assert.deepEqual(scripts.filter((f) => readFileSync(path.join('scripts', f), 'utf8').includes('googleads.googleapis')).map((f) => f.replaceAll('\\', '/')), ['lib/ads-client.mjs']);
    const client = readFileSync('scripts/lib/ads-client.mjs', 'utf8');
    assert.equal(client.match(/fetchImpl\(/g).length, 1, 'one place sends requests');
    assert.equal(client.match(/ADS_HOST/g).length, 2, 'one place builds a Google Ads address');
    assert.match(client, /assertHarmless\(url, body\);\n\s+return post\(/);
    assert.doesNotMatch(readFileSync('scripts/ads-check.mjs', 'utf8'), /fetchImpl\(|https:\/\/[a-z.]*googleapis/);
  });

  it('never asks for performance, billing or user details', async () => {
    const google = fakeGoogle(matching());
    await run({ google });
    for (const { body } of google.requests.filter((r) => r.body?.query)) assert.doesNotMatch(body.query, /metrics\.|segments\.|billing|customer_user_access|invoice|payments/);
  });
});

describe('signing in (REQ-ADS-001)', () => {
  it('uses the job’s identity and a short token for Google Ads only', async () => {
    const { google } = await run();
    const [identity, exchange, impersonate, customer] = google.requests;
    assert.equal(identity.url, `https://github.example/token?v=1&audience=${encodeURIComponent(`https://iam.googleapis.com/${ENV.GOOGLE_ADS_WIF_PROVIDER}`)}`);
    assert.equal(exchange.body.audience, `//iam.googleapis.com/${ENV.GOOGLE_ADS_WIF_PROVIDER}`);
    assert.equal(exchange.body.subjectToken, 'oidc-token');
    assert.ok(impersonate.url.includes(ENV.GOOGLE_ADS_LIVE_SERVICE_ACCOUNT));
    assert.deepEqual(impersonate.body, { scope: ['https://www.googleapis.com/auth/adwords'], lifetime: '600s' });
    assert.equal(customer.headers.Authorization, 'Bearer ads-token');
    assert.ok(!('login-customer-id' in customer.headers) && !('developer-token' in customer.headers));
  });

  it('keeps the test and live settings apart, with no falling back', async () => {
    const test = readSettings({ ...ENV, ADS_ACCOUNT: 'test' });
    assert.deepEqual([test.serviceAccount, test.customerId, test.loginCustomerId], [ENV.GOOGLE_ADS_TEST_SERVICE_ACCOUNT, '1231231234', MANAGER]);
    for (const name of ['GOOGLE_ADS_LIVE_SERVICE_ACCOUNT', 'GOOGLE_ADS_LIVE_CUSTOMER_ID', 'GOOGLE_ADS_WIF_PROVIDER', 'ACTIONS_ID_TOKEN_REQUEST_TOKEN']) {
      const { code, google } = await run({ env: { [name]: '' } });
      assert.equal(code, 1, name);
      assert.ok(!google.requests.some((r) => r.url.includes('googleads')), name);
    }
    for (const account of ['', 'Live', 'both']) assert.match((await run({ env: { ADS_ACCOUNT: account } })).text, /must be "test" or "live"/);
  });

  it('checks the file before signing in, and refuses a file name that leaves the folder', async () => {
    for (const env of [{ ADS_FILE: '../../package.json' }, { ADS_FILE: 'missing.json' }, { ADS_FILE: '' }]) {
      const { code, google } = await run({ env });
      assert.equal(code, 1);
      assert.equal(google.requests.length, 0);
    }
    const { google, text } = await run({ file: campaign({ status: 'enabled' }) });
    assert.match(text, /always paused/);
    assert.equal(google.requests.length, 0);
  });
});

describe('failures and Google’s errors (REQ-ADS-001)', () => {
  const STEPS = ['identity', 'exchange', 'impersonate', 'customer', 'names', 'details', 'criteria', 'groups', 'keywords', 'ads', 'assets', 'validate'];
  const broken = {
    'a refusal': () => Response.json({ error: { message: `raw google text ${CUSTOMER}` } }, { status: 403 }),
    'a server error that is not JSON': () => new Response(`raw google text ${CUSTOMER}`, { status: 502 }),
    'a dropped connection': () => { throw new Error(`raw google text ${CUSTOMER}`); },
    'a timeout': () => { throw new DOMException(`raw google text ${CUSTOMER}`, 'TimeoutError'); },
    'an answer cut short': () => new Response('{"results": [', { status: 200 }),
    'an answer that is not an object': () => Response.json(['PRIVATE']),
  };
  for (const [name, respond] of Object.entries(broken)) {
    it(`fails clearly on ${name}, at every step`, async () => {
      for (const at of STEPS) {
        const account = matching();
        account.keywords = []; // so that there is something to validate
        const { code, text } = await run({ google: fakeGoogle(account, (step) => (step === at ? respond() : undefined)) });
        assert.equal(code, 1, at);
        assert.match(text, /could not be completed\. Nothing was changed/, at);
        assert.doesNotMatch(text, /accepted these changes|unexpected error/, at);
      }
    });
  }

  it('never takes an empty answer for "no campaign"', async () => {
    for (const at of ['customer', 'names', 'details', 'groups']) {
      const { code, text } = await run({ google: fakeGoogle(matching(), (step) => (step === at ? Response.json({}) : undefined)) });
      assert.equal(code, 1, at);
      assert.match(text, /incomplete/, at);
    }
  });

  it('never takes a row with a missing part for something the account lacks', async () => {
    const gaps = {
      'a campaign with no budget amount': (a) => delete a.details[0].campaignBudget.amountMicros,
      'a campaign with no bidding type': (a) => delete a.details[0].campaign.biddingStrategyType,
      'a location with no place': (a) => delete a.criteria[0].campaignCriterion.location,
      'a criterion of no known type': (a) => delete a.criteria[1].campaignCriterion.type,
      'a negative keyword with no text': (a) => delete a.criteria[2].campaignCriterion.keyword.text,
      'an ad group with no name': (a) => (a.groups = [{ adGroup: { resourceName: res('adGroups', 5) } }]),
      'a keyword with no match type': (a) => delete a.keywords[0].adGroupCriterion.keyword.matchType,
      'a keyword with no ad group': (a) => delete a.keywords[0].adGroup,
      'an ad with no headlines': (a) => delete a.ads[0].adGroupAd.ad.responsiveSearchAd.headlines,
      'an ad with no web address': (a) => delete a.ads[0].adGroupAd.ad.finalUrls,
      'a sitelink with no text': (a) => delete a.assets[0].asset.sitelinkAsset.linkText,
      'a callout with no text': (a) => delete a.assets[1].asset.calloutAsset,
      'an empty row': (a) => a.groups.push({}),
    };
    for (const [name, spoil] of Object.entries(gaps)) {
      const account = matching();
      spoil(account);
      const { code, text, google } = await run({ google: fakeGoogle(account) });
      assert.equal(code, 1, name);
      assert.match(text, /the answer was incomplete/, name);
      assert.doesNotMatch(text, /would be created|is different/, name);
      assert.ok(!google.steps().includes('validate'), name);
    }
  });

  it('explains Google’s errors in plain words, pointing at the file, without its text', async () => {
    const google = fakeGoogle(EMPTY, (step) =>
      step === 'validate'
        ? failure([
            errorAt(8, { policyFindingError: 'POLICY_FINDING' }, { fieldName: 'ad_group_ad_operation' }, { fieldName: 'create' }, { fieldName: 'ad' }, { fieldName: 'responsive_search_ad' }, { fieldName: 'headlines', index: 1 }, { fieldName: 'text' }),
            errorAt(1, { someNewError: `CUSTOMER_${CUSTOMER}` }),
            errorAt(0, { rangeError: 'TOO_LOW' }),
            { errorCode: { 'PRIVATE key': 'PRIVATE' } },
          ])
        : undefined,
    );
    const { code, text, google: used } = await run({ google });
    assert.equal(code, 1);
    const label = (i) => Object.keys(used.requests.at(-1).body.mutateOperations[i])[0];
    assert.equal(label(8), 'adGroupAdOperation');
    assert.match(text, /Google would refuse this \(4 problems\)/);
    assert.match(text, /budget USD 10\.50 a day: Google would not accept this \(rangeError\.TOO_LOW\)/);
    assert.match(text, /campaign "Test campaign".*: Google would not accept this \(an unnamed error\)/);
    assert.match(text, /headline 2: Google's ad policy check has a concern about this text or page \(policyFindingError\.POLICY_FINDING\)/);
    assert.match(text, /the request as a whole: Google would not accept this \(an unnamed error\)/);
    assert.doesNotMatch(text, /accepted these changes/);
  });

  it('gives the code when Google refuses the whole request, for example without Explorer access', async () => {
    const refused = () => failure([{ errorCode: { authorizationError: 'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION' }, message: `raw google text ${CUSTOMER}` }], 403);
    const { code, text } = await run({ google: fakeGoogle(EMPTY, (step) => (step === 'customer' ? refused() : undefined)) });
    assert.equal(code, 1);
    assert.match(text, /account: Google refused the request \(HTTP 403, authorizationError\.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION\)/);
  });

  it('does not take a success that carries an error for a pass', async () => {
    const { code } = await run({ google: fakeGoogle(EMPTY, (step) => (step === 'validate' ? Response.json({ partialFailureError: { code: 3, message: 'raw google text' } }) : undefined)) });
    assert.equal(code, 1);
  });

  it('hides the details of a fault in the script itself', async () => {
    const google = { ...fakeGoogle(), fetchImpl: undefined };
    const lines = [];
    const code = await main([], { ...ENV, get ADS_FILE() { throw new Error(`raw google text ${CUSTOMER}`); } }, { fetchImpl: google.fetchImpl, print: (l) => lines.push(l) });
    assert.equal(code, 1);
    assert.match(lines.join('\n'), /unexpected error \(the details are not shown/);
    assert.ok(!lines.join('\n').includes(CUSTOMER));
  });

  it('writes the same lines, and nothing more, to the job summary', async () => {
    const summary = path.join(folder({}), 'summary.md');
    const { lines } = await run({ env: { GITHUB_STEP_SUMMARY: summary } });
    assert.equal(readFileSync(summary, 'utf8'), `~~~text\n${lines.join('\n')}\n~~~\n`);
  });
});

describe('showing the campaign before approval (REQ-ADS-001)', () => {
  const show = async (file, env = {}) => {
    const lines = [];
    const summary = path.join(folder({}), 'summary.md');
    const fetchImpl = () => assert.fail('nothing may be sent');
    // No Google setting is given: this step must work without any.
    const code = await main(['--show'], { ADS_ACCOUNT: 'test', ADS_FILE: 'test.json', GITHUB_STEP_SUMMARY: summary, ...env }, { fetchImpl, dir: folder({ 'test.json': file }), print: (l) => lines.push(l) });
    return { code, text: lines.join('\n'), summary: readFileSync(summary, 'utf8') };
  };

  it('shows every value in the file, on the run’s page as well as in the log, without a secret or a request', async () => {
    const file = campaign({ negativeKeywords: [{ text: 'jobs', match: 'phrase' }, { text: 'free courses', match: 'exact' }] });
    const { code, text, summary } = await show(file);
    assert.equal(code, 0);
    assert.equal(summary, `~~~text\n${text}\n~~~\n`);
    const values = (v) => (typeof v === 'string' ? [v] : v !== null && typeof v === 'object' ? Object.values(v).flatMap(values) : []);
    assert.ok(values(file).length > 20);
    for (const value of values(file)) assert.ok(text.includes(value), value);
    assert.match(text, /^Daily budget: USD 10\.50$/m);
    assert.match(text, /^Bidding: maximize-clicks, at most USD 2\.00 a click$/m);
    assert.match(text, /^Shown on: Google Search only$/m);
    assert.match(text, /^EU political advertising: no$/m);
  });

  it('says plainly which account is meant, and that approving changes nothing', async () => {
    assert.match((await show(campaign())).text, /^To be approved: compare test\.json with the test Google Ads account\.\nApproving changes nothing/);
    assert.match((await show(campaign(), { ADS_ACCOUNT: 'live' })).text, /^To be approved: compare test\.json with the LIVE Google Ads account\.\n/);
  });

  it('shows settings that are easy to miss: no click limit, search partners and political ads', async () => {
    const { text } = await show(campaign({ bidding: { strategy: 'maximize-clicks' }, searchPartners: true, euPoliticalAds: true }));
    assert.match(text, /^Bidding: maximize-clicks, with no limit on the price of a click$/m);
    assert.match(text, /^Shown on: Google Search and its search partners$/m);
    assert.match(text, /^EU political advertising: yes$/m);
  });

  it('fails, so that no approval is asked for, on a bad file, file name or account', async () => {
    for (const [file, env, expected] of [
      [campaign({ callouts: ['x'.repeat(26)] }), {}, /callout 1: is 26 characters/],
      [campaign(), { ADS_FILE: 'other.json' }, /there is no such file/],
      [campaign(), { ADS_FILE: '../PRIVATE' }, /the file name must be/],
      [campaign(), { ADS_ACCOUNT: 'both' }, /must be "test" or "live"/],
    ]) {
      const { code, text } = await show(file, env);
      assert.equal(code, 1);
      assert.match(text, expected);
      assert.doesNotMatch(text, /To be approved|PRIVATE/);
    }
  });
});
