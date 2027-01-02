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
import { CAMPAIGN_DIR, CampaignError, readCampaign } from './lib/ads-campaign.mjs';
import { checkAccountKind, findCampaign, newItems, plan, readAccountCampaign, readBack, refusedLines } from './lib/ads-plan.mjs';

export { plan };

const say = (value) => JSON.stringify(value);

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

  await checkAccountKind(client, { live: settings.live, currency: file.budget.currency });
  return { settings, file, client, options: { ...settings, token, fetchImpl } };
}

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
