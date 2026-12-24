#!/usr/bin/env node
// Checks the two approval gates of a Gift Aid script deployment before its Google credential is used (#135).
// GitHub creates an environment that doesn't exist, with no reviewers, as soon as a workflow names it. A gate that
// was never set up, or was loosened later, would then let a run straight through. So the last job runs this first,
// and stops unless both gates are set up and both approvals were given in this run, by two different accounts.
// Reads GitHub's API only; prints gate names and fixed messages, never account names.
// Usage in the workflow: GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID set, then
//   node scripts/check-deploy-gates.mjs gift-aid-treasurer gift-aid-deploy

import { pathToFileURL } from 'node:url';

/** What is wrong with one environment's settings (GET /repos/{repo}/environments/{name}); [] when it is a real gate. */
export function gateProblems(name, environment, branches) {
  if (!environment) return [`${name}: the environment is not set up`];
  const problems = [];
  const rule = (environment.protection_rules ?? []).find((r) => r.type === 'required_reviewers');
  if (!rule?.reviewers?.length) problems.push(`${name}: it has no required reviewers`);
  if (environment.can_admins_bypass !== false) problems.push(`${name}: administrators can bypass it`);
  const names = (branches ?? []).map((b) => b.name);
  if (environment.deployment_branch_policy?.custom_branch_policies !== true || names.length !== 1 || names[0] !== 'main') {
    problems.push(`${name}: it is not limited to the main branch`);
  }
  return problems;
}

/** What is wrong with this run's approvals (GET /repos/{repo}/actions/runs/{id}/approvals). */
export function approvalProblems(gates, approvals) {
  const problems = [];
  const approvers = gates.map((gate) => {
    const ids = (approvals ?? [])
      .filter((a) => a.state === 'approved' && a.environments?.some((e) => e.name === gate) && a.user?.id)
      .map((a) => a.user.id);
    if (!ids.length) problems.push(`${gate}: no approval is recorded for this run`);
    return new Set(ids);
  });
  if (!problems.length) {
    const [first, second] = approvers;
    const distinct = [...first].some((a) => [...second].some((b) => a !== b));
    if (!distinct) problems.push('both gates were approved by the same account');
  }
  return problems;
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
    const environment = await api(`environments/${gate}`);
    const policies = environment ? await api(`environments/${gate}/deployment-branch-policies`) : null;
    problems.push(...gateProblems(gate, environment, policies?.branch_policies));
  }
  return [...problems, ...approvalProblems(gates, await api(`actions/runs/${runId}/approvals`))];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const gates = process.argv.slice(2);
  const { GH_TOKEN: token, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: runId } = process.env;
  try {
    if (gates.length !== 2 || !token || !repository || !runId) throw new Error('Two gate names and the workflow settings are needed');
    const problems = await checkGates({ gates, repository, runId, token });
    for (const p of problems) console.error(`::error::${p} (docs/APPS-SCRIPT-DEPLOY.md §2)`);
    if (problems.length) process.exitCode = 1;
    else console.log('Both approval gates are set up, and both approvals are recorded for this run.');
  } catch (error) {
    // Fails closed: if the gates can't be checked, nothing is deployed.
    console.error(`::error::The approval gates could not be checked: ${error.message}.`);
    process.exitCode = 1;
  }
}
