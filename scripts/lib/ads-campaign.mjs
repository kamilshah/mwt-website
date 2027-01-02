// T-117: the campaign files (integrations/google-ads/campaigns/*.json). No network and no secrets.
// The format is described in docs/GOOGLE-ADS-SETUP.md, and its rules are in ads-rules.mjs. Files and the check's output
// are public, so a file holds only what may be published.
import { readFileSync } from 'node:fs';
import { campaignProblems as problemsOn } from './ads-rules.mjs';

export * from './ads-rules.mjs';

export const CAMPAIGN_DIR = 'integrations/google-ads/campaigns';
export const FILE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*\.json$/;

const site = () => JSON.parse(readFileSync('content/charity.json', 'utf8')).website.url;

/** Every problem in one parsed campaign file, in plain words; [] when it is fine. */
export const campaignProblems = (campaign, siteUrl = site()) => problemsOn(campaign, siteUrl);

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
