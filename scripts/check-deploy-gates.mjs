#!/usr/bin/env node
// Checks the approval gate of a Gift Aid script deployment before its Google credential is used (#135).
// GitHub creates an environment that doesn't exist, with no reviewers, as soon as a workflow names it. A gate that
// was never set up, or was loosened later, would then let a run straight through. So the job runs this first, and
// stops unless the repository owner is the gate's only reviewer and approved this run.
// The owner is a numeric GitHub account ID given by GitHub itself (github.repository_owner_id): no setting can change
// it, and unlike a username it can't be renamed or reused.
// Reads GitHub's API only; prints the gate's name and fixed messages, never account names or IDs.
// Usage in the workflow: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID and OWNER_ID set, then
//   node scripts/check-deploy-gates.mjs

import { pathToFileURL } from 'node:url';

/** The Gift Aid gate and the only account that may review it. Throws if the owner isn't known. */
export function giftAidGate(ownerId) {
  if (!/^[1-9]\d*$/.test(ownerId ?? '')) throw new Error('the repository owner is not known');
  return { name: 'gift-aid-deploy', reviewerId: Number(ownerId) };
}

/** What is wrong with the environment's settings (GET /repos/{repo}/environments/{name}); [] when it is a real gate. */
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

/** What is wrong with this run's approvals (GET /repos/{repo}/actions/runs/{id}/approvals). */
export function approvalProblems({ name, reviewerId }, approvals) {
  const given = (approvals ?? []).filter((a) => a.state === 'approved' && a.environments?.some((e) => e.name === name));
  if (!given.length) return [`${name}: no approval is recorded for this run`];
  return given.every((a) => a.user?.id === reviewerId) ? [] : [`${name}: it was approved by someone other than the expected person`];
}

export async function checkGate({ gate, repository, runId, token, fetchImpl = fetch }) {
  const api = async (path) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repository}/${path}`, {
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    return res.json();
  };
  const environment = await api(`environments/${gate.name}`);
  const policies = environment ? await api(`environments/${gate.name}/deployment-branch-policies`) : null;
  return [
    ...gateProblems(gate, environment, policies?.branch_policies),
    ...approvalProblems(gate, await api(`actions/runs/${runId}/approvals`)),
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { GH_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: runId, OWNER_ID: ownerId } = process.env;
  try {
    if (!token || !repository || !runId) throw new Error('the workflow settings are missing');
    const problems = await checkGate({ gate: giftAidGate(ownerId), repository, runId, token });
    for (const p of problems) console.error(`::error::${p} (docs/APPS-SCRIPT-DEPLOY.md §2)`);
    if (problems.length) process.exitCode = 1;
    else console.log('The approval gate is set up for the owner, who approved this run.');
  } catch (error) {
    // Fails closed: if the gate can't be checked, nothing is deployed.
    console.error(`::error::The approval gate could not be checked: ${error.message}.`);
    process.exitCode = 1;
  }
}
