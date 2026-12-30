#!/usr/bin/env node
// Checks the two approval gates of a Gift Aid script deployment before its Google credential is used (#135).
// GitHub creates an environment that doesn't exist, with no reviewers, as soon as a workflow names it. A gate that
// was never set up, or was loosened later, would then let a run straight through. So the last job runs this first,
// and stops unless both gates are set up for the right person, that person alone approved each one in this run, and
// the owner's gate opened only after the Treasurer's had passed. The two must be different accounts.
// Who the right people are, as numeric GitHub account IDs (a username can be renamed and reused; an ID can't):
//   OWNER_ID      the repository owner, given by GitHub itself (github.repository_owner_id), so no setting can change it
//   TREASURER_ID  the GIFTAID_TREASURER_GITHUB_ID variable of the gift-aid-deploy environment
// Reads GitHub's API only; prints gate names and fixed messages, never account names or IDs.
// Usage in the workflow: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, TREASURER_ID and OWNER_ID
// set, then
//   node scripts/check-deploy-gates.mjs
//
// The Google Ads check (T-117, #254) has one gate, the owner's, and no Treasurer. It uses the same rules:
//   node scripts/check-deploy-gates.mjs google-ads

import { pathToFileURL } from 'node:url';

/** The gates in order, each with the only account that may review it. Throws if either account isn't known. */
export function expectedGates({ treasurerId, ownerId }) {
  const isId = (id) => /^[1-9]\d*$/.test(id ?? '');
  if (!isId(ownerId)) throw new Error('the repository owner is not known');
  if (!isId(treasurerId)) throw new Error('GIFTAID_TREASURER_GITHUB_ID is not set to a numeric GitHub account ID');
  if (treasurerId === ownerId) throw new Error('the Treasurer and the owner must use different accounts');
  return [
    { name: 'gift-aid-treasurer', job: 'gift-aid-treasurer', reviewerId: Number(treasurerId) },
    { name: 'gift-aid-deploy', job: 'gift-aid', reviewerId: Number(ownerId) },
  ];
}

/** The one gate of the Google Ads check: the owner's. Throws if the owner isn't known. */
export function expectedAdsGate({ ownerId }) {
  if (!/^[1-9]\d*$/.test(ownerId ?? '')) throw new Error('the repository owner is not known');
  return [{ name: 'google-ads', job: 'check', reviewerId: Number(ownerId) }];
}

/** What is wrong with one environment's settings (GET /repos/{repo}/environments/{name}); [] when it is a real gate. */
export function gateProblems({ name, reviewerId }, environment, branches) {
  if (!environment) return [`${name}: the environment is not set up`];
  const problems = [];
  const reviewers = (environment.protection_rules ?? [])
    .filter((r) => r.type === 'required_reviewers')
    .flatMap((r) => r.reviewers ?? []);
  // Exactly one named person: GitHub lets any one listed reviewer approve, and a team's members can change.
  if (!reviewers.length) problems.push(`${name}: it has no required reviewers`);
  else if (reviewers.length !== 1 || reviewers[0].type !== 'User' || reviewers[0].reviewer?.id !== reviewerId) {
    problems.push(`${name}: its required reviewer is not exactly the expected person`);
  }
  if (environment.can_admins_bypass !== false) problems.push(`${name}: administrators can bypass it`);
  const names = (branches ?? []).map((b) => b.name);
  if (environment.deployment_branch_policy?.custom_branch_policies !== true || names.length !== 1 || names[0] !== 'main') {
    problems.push(`${name}: it is not limited to the main branch`);
  }
  return problems;
}

/** What is wrong with this run's approvals (GET /repos/{repo}/actions/runs/{id}/approvals): exactly one per gate. */
export function approvalProblems(gates, approvals) {
  const given = (approvals ?? []).filter((a) => a.state === 'approved');
  const problems = [];
  // One review can cover several waiting gates at once. These two never wait together, so that would be out of order.
  const known = new Set(gates.map((g) => g.name));
  if (given.some((a) => a.environments?.length !== 1 || !known.has(a.environments[0].name))) {
    problems.push(`this run has an approval that is not for exactly one of the ${gates.length === 1 ? 'expected gates' : 'two gates'}`);
  }
  for (const { name, reviewerId } of gates) {
    const own = given.filter((a) => a.environments?.some((e) => e.name === name));
    if (!own.length) problems.push(`${name}: no approval is recorded for this run`);
    else if (own.some((a) => a.user?.id !== reviewerId)) problems.push(`${name}: it was approved by someone other than the expected person`);
    else if (own.length > 1) problems.push(`${name}: it was approved more than once`);
  }
  return problems;
}

/**
 * Whether the gates were passed in order (GET /repos/{repo}/actions/runs/{id}/attempts/1/jobs). GitHub's approval
 * records have no time, but it creates a job, and so asks for its approval, only once the job it needs has finished.
 */
export function orderProblems([first, last], jobs) {
  const only = (name) => {
    const found = (jobs ?? []).filter((j) => j.name === name);
    return found.length === 1 ? found[0] : null;
  };
  const before = only(first.job);
  const after = only(last.job);
  if (before?.status !== 'completed' || before.conclusion !== 'success') return [`${first.name}: it had not passed`];
  // A missing or unreadable time compares as false, so it counts as out of order.
  if (!(Date.parse(after?.created_at) >= Date.parse(before.completed_at))) {
    return [`${last.name}: it did not open after ${first.name} had passed`];
  }
  return [];
}

export async function checkGates({ gates, repository, runId, token, fetchImpl = fetch }) {
  const api = async (path) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repository}/${path}`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  };
  const problems = [];
  for (const gate of gates) {
    const environment = await api(`environments/${gate.name}`);
    const policies = environment ? await api(`environments/${gate.name}/deployment-branch-policies`) : null;
    problems.push(...gateProblems(gate, environment, policies?.branch_policies));
  }
  const approvals = approvalProblems(gates, await api(`actions/runs/${runId}/approvals`));
  if (gates.length === 1) return [...problems, ...approvals]; // One gate has no order to check.
  const jobs = await api(`actions/runs/${runId}/attempts/1/jobs`);
  return [...problems, ...approvals, ...orderProblems(gates, jobs?.jobs)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GH_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: attempt, TREASURER_ID, OWNER_ID } = process.env;
  try {
    if (!token || !repository || !runId) throw new Error('the workflow settings are missing');
    // A re-run keeps the approvals of the first try, so they would no longer show that this try was approved.
    if (attempt !== '1') throw new Error('a re-run cannot be used; start a new run, so that it is approved again');
    const which = process.argv.slice(2);
    if (which.length && (which.length !== 1 || which[0] !== 'google-ads')) throw new Error('the gates to check are not known');
    const ads = which.length === 1;
    const gates = ads ? expectedAdsGate({ ownerId: OWNER_ID }) : expectedGates({ treasurerId: TREASURER_ID, ownerId: OWNER_ID });
    const problems = await checkGates({ gates, repository, runId, token });
    for (const p of problems) console.error(`::error::${p} (${ads ? 'docs/GOOGLE-ADS-SETUP.md §4' : 'docs/APPS-SCRIPT-DEPLOY.md §2'})`);
    if (problems.length) process.exitCode = 1;
    else console.log(ads ? 'The approval gate is set up for the owner, who approved this run.' : 'Both approval gates are set up for the Treasurer and the owner, who approved this run in that order.');
  } catch (error) {
    // Fails closed: if the gates can't be checked, the job stops here.
    console.error(`::error::The approval gates could not be checked: ${error.message}.`);
    process.exitCode = 1;
  }
}
