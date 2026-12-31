// T-117: the campaign file (integrations/google-ads/campaigns/*.json) and its rules. No network and no secrets.
// The format is described in docs/GOOGLE-ADS-SETUP.md. Files and the check's output are public, so a file holds only
// what may be published. Limits come from Google's description of Google Ads API v26.
import { readFileSync } from 'node:fs';

export const CAMPAIGN_DIR = 'integrations/google-ads/campaigns';
export const FILE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*\.json$/;

// Google's fixed numbers for places and languages. Add a line when a campaign needs another one.
export const LOCATIONS = { 'United Kingdom': 'geoTargetConstants/2826' };
export const LANGUAGES = { English: 'languageConstants/1000' };
export const MATCH_TYPES = { broad: 'BROAD', phrase: 'PHRASE', exact: 'EXACT' };
export const STRATEGIES = { 'maximize-clicks': 'TARGET_SPEND', 'maximize-conversions': 'MAXIMIZE_CONVERSIONS' };

const site = () => JSON.parse(readFileSync('content/charity.json', 'utf8')).website.url;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const quote = (v) => JSON.stringify(v);
/** Google counts full-width characters (Chinese, Japanese, Korean and most emoji) as two. */
export const adLength = (text) => [...text].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{1f000}-\u{3ffff}]/u.test(c) ? 2 : 1), 0);
export const micros = (amount) => String(Math.round(amount * 1_000_000));
/** Keywords are the same whatever their capitals or spacing. */
export const keywordKey = ({ text, match }) => `${text.trim().replace(/\s+/g, ' ').toLowerCase()}|${match}`;

/** Every problem in one parsed campaign file, in plain words; [] when it is fine. */
export function campaignProblems(campaign, siteUrl = site()) {
  const problems = [];
  const add = (where, message) => problems.push(`${where}: ${message}`);

  const keys = (value, where, required, optional = []) => {
    if (!isObject(value)) {
      add(where, 'must be an object');
      return false;
    }
    for (const key of required) if (!Object.hasOwn(value, key)) add(where, `"${key}" is missing`);
    for (const key of Object.keys(value)) {
      if (required.includes(key) || optional.includes(key)) continue;
      add(where, key === 'status' ? '"status" can\'t be set: a new campaign is always paused, and only the Owner switches one on in Google Ads' : `${quote(key)} is not a known field`);
    }
    return true;
  };
  const text = (value, where, max) => {
    // Control and invisible direction characters could hide text in the public log, or break its lines.
    if (typeof value !== 'string' || !value.trim()) add(where, 'must be text');
    else if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u.test(value)) add(where, 'has an invisible or control character');
    else if (value !== value.trim()) add(where, 'starts or ends with a space');
    else if (adLength(value) > max) add(where, `is ${adLength(value)} characters; the most is ${max}`);
    else return true;
    return false;
  };
  const list = (value, where, min, max = Infinity) => {
    if (!Array.isArray(value)) add(where, 'must be a list');
    else if (value.length < min || value.length > max) add(where, `needs ${max === Infinity ? `at least ${min}` : `${min} to ${max}`}, and has ${value.length}`);
    return Array.isArray(value) ? value : [];
  };
  const unique = (values, where) => {
    const seen = new Set();
    for (const value of values) {
      if (seen.has(value)) add(where, 'the same entry is there twice');
      seen.add(value);
    }
  };
  const link = (value, where) => {
    if (!text(value, where, 2048)) return;
    let url;
    try {
      url = new URL(value);
    } catch {
      add(where, 'is not a full web address');
      return;
    }
    // The parsed address decides, and the text must start the same way, so nothing depends on how a browser repairs it.
    if (url.origin !== siteUrl || url.username || url.password || !(value === siteUrl || value.startsWith(`${siteUrl}/`))) add(where, `must be a page on ${siteUrl}`);
  };
  const choice = (value, where, options) => {
    if (typeof value !== 'string' || !Object.hasOwn(options, value)) add(where, `must be one of: ${Object.keys(options).join(', ')}`);
  };
  const money = (value, where) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) add(where, 'must be an amount above zero with at most two decimal places');
  };
  const keywords = (value, where, min) => {
    const entries = list(value, where, min);
    entries.forEach((keyword, i) => {
      const at = `${where} ${i + 1}`;
      if (!keys(keyword, at, ['text', 'match'])) return;
      if (text(keyword.text, `${at} text`, 80) && keyword.text.split(/\s+/).length > 10) add(at, 'has more than 10 words');
      choice(keyword.match, `${at} match`, MATCH_TYPES);
    });
    unique(entries.filter((k) => typeof k?.text === 'string').map(keywordKey), where);
  };

  const FIELDS = ['name', 'budget', 'bidding', 'searchPartners', 'languages', 'locations', 'euPoliticalAds', 'negativeKeywords', 'sitelinks', 'callouts', 'adGroups'];
  if (!keys(campaign, 'campaign', FIELDS)) return problems;

  text(campaign.name, 'campaign name', 128);
  if (keys(campaign.budget, 'budget', ['dailyAmount', 'currency'])) {
    money(campaign.budget.dailyAmount, 'budget dailyAmount');
    if (!/^[A-Z]{3}$/.test(campaign.budget.currency)) add('budget currency', 'must be a three-letter code, such as USD');
  }
  if (keys(campaign.bidding, 'bidding', ['strategy'], ['maxCpc'])) {
    choice(campaign.bidding.strategy, 'bidding strategy', STRATEGIES);
    if (Object.hasOwn(campaign.bidding, 'maxCpc')) {
      money(campaign.bidding.maxCpc, 'bidding maxCpc');
      if (campaign.bidding.strategy !== 'maximize-clicks') add('bidding maxCpc', 'only works with maximize-clicks');
    }
  }
  for (const flag of ['searchPartners', 'euPoliticalAds']) if (typeof campaign[flag] !== 'boolean') add(flag, 'must be true or false');
  for (const [field, options] of [['languages', LANGUAGES], ['locations', LOCATIONS]]) {
    const entries = list(campaign[field], field, 1);
    entries.forEach((entry) => choice(entry, field, options));
    unique(entries, field);
  }
  keywords(campaign.negativeKeywords, 'negative keyword', 0);

  const sitelinks = list(campaign.sitelinks, 'sitelinks', 0, 20);
  sitelinks.forEach((sitelink, i) => {
    const at = `sitelink ${i + 1}`;
    if (!keys(sitelink, at, ['text', 'url'], ['description1', 'description2'])) return;
    text(sitelink.text, `${at} text`, 25);
    link(sitelink.url, `${at} url`);
    if (Object.hasOwn(sitelink, 'description1') !== Object.hasOwn(sitelink, 'description2')) add(at, 'needs both descriptions or neither');
    for (const field of ['description1', 'description2']) if (Object.hasOwn(sitelink, field)) text(sitelink[field], `${at} ${field}`, 35);
  });
  unique(sitelinks.map((s) => s?.text), 'sitelinks');
  const callouts = list(campaign.callouts, 'callouts', 0, 20);
  callouts.forEach((callout, i) => text(callout, `callout ${i + 1}`, 25));
  unique(callouts, 'callouts');

  const groups = list(campaign.adGroups, 'adGroups', 1);
  groups.forEach((group, i) => {
    let at = `ad group ${i + 1}`;
    if (!keys(group, at, ['name', 'keywords', 'ads'])) return;
    if (text(group.name, `${at} name`, 128)) at = `ad group ${quote(group.name)}`;
    keywords(group.keywords, `${at} keyword`, 1);
    list(group.ads, `${at} ads`, 1, 3).forEach((ad, j) => {
      const adAt = `${at} ad ${j + 1}`;
      if (!keys(ad, adAt, ['headlines', 'descriptions', 'url'], ['path1', 'path2'])) return;
      for (const [field, name, min, max, length] of [['headlines', 'headline', 3, 15, 30], ['descriptions', 'description', 2, 4, 90]]) {
        const entries = list(ad[field], `${adAt} ${field}`, min, max);
        entries.forEach((entry, k) => text(entry, `${adAt} ${name} ${k + 1}`, length));
        unique(entries, `${adAt} ${field}`);
      }
      for (const field of ['path1', 'path2']) if (Object.hasOwn(ad, field)) text(ad[field], `${adAt} ${field}`, 15);
      if (Object.hasOwn(ad, 'path2') && !Object.hasOwn(ad, 'path1')) add(adAt, 'path2 needs path1');
      link(ad.url, `${adAt} url`);
    });
  });
  unique(groups.map((g) => g?.name), 'ad group names');
  return problems;
}

/** Reads one campaign file by name. Returns the campaign, or throws with the list of problems. */
export function readCampaign(name, dir = CAMPAIGN_DIR) {
  if (!FILE_NAME.test(name ?? '')) throw new CampaignError(['the file name must be small letters, numbers and dashes, ending in .json']);
  let source;
  try {
    source = readFileSync(`${dir}/${name}`, 'utf8');
  } catch {
    throw new CampaignError([`there is no such file in ${CAMPAIGN_DIR}`]);
  }
  let campaign;
  try {
    campaign = JSON.parse(source);
  } catch {
    throw new CampaignError(['it is not valid JSON']);
  }
  const problems = campaignProblems(campaign);
  if (problems.length) throw new CampaignError(problems);
  return campaign;
}

export class CampaignError extends Error {
  constructor(problems) {
    super(problems.join('; '));
    this.problems = problems;
  }
}
