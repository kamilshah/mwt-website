#!/usr/bin/env node
// Deletes every Cloudflare Pages *preview* deployment for one branch, so closed or merged PRs
// do not keep using the free-tier allowance. Production deployments are never touched.
//
// Usage: node scripts/delete-branch-previews.mjs --branch <name> [--project mwt-website-preview] [--dry-run]
// Env:   CLOUDFLARE_API_TOKEN (Pages: Edit), CLOUDFLARE_ACCOUNT_ID
// Logs only counts and short deployment ids; never the token.

import path from 'node:path';

const API = 'https://api.cloudflare.com/client/v4';
const PER_PAGE = 25;

/** Lists all deployments of a project (all pages). */
async function listDeployments({ accountId, token, project, fetchImpl }) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const url = `${API}/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}/deployments?env=preview&page=${page}&per_page=${PER_PAGE}`;
    const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Listing deployments failed (HTTP ${res.status}).`);
    const body = await res.json();
    const batch = body.result ?? [];
    all.push(...batch);
    const totalPages = body.result_info?.total_pages ?? 1;
    if (page >= totalPages || batch.length === 0) break;
  }
  return all;
}

/**
 * Deletes the branch's preview deployments. Returns { found, deleted, failed }.
 * `force=true` is required for the deployment the branch alias currently points to.
 */
export async function deleteBranchPreviews({ accountId, token, project, branch, fetchImpl = fetch, dryRun = false, log = console.log }) {
  if (!accountId || !token) throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required.');
  if (!branch) throw new Error('A branch name is required.');
  if (branch === 'main') throw new Error('Refusing to delete deployments for main.');

  const deployments = (await listDeployments({ accountId, token, project, fetchImpl })).filter(
    (d) => d.environment === 'preview' && d.deployment_trigger?.metadata?.branch === branch,
  );
  log(`Found ${deployments.length} preview deployment(s) for the branch in ${project}.`);

  let deleted = 0;
  let failed = 0;
  for (const d of deployments) {
    const shortId = String(d.id).slice(0, 8);
    if (dryRun) {
      log(`[dry run] would delete ${shortId}`);
      continue;
    }
    const url = `${API}/accounts/${accountId}/pages/projects/${encodeURIComponent(project)}/deployments/${d.id}?force=true`;
    const res = await fetchImpl(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      deleted += 1;
      log(`Deleted ${shortId}`);
    } else {
      failed += 1;
      log(`Could not delete ${shortId} (HTTP ${res.status})`);
    }
  }
  return { found: deployments.length, deleted, failed };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };
  try {
    const result = await deleteBranchPreviews({
      accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
      token: process.env.CLOUDFLARE_API_TOKEN,
      project: value('--project') || process.env.CF_PAGES_PROJECT || 'mwt-website-preview',
      branch: value('--branch'),
      dryRun: args.includes('--dry-run'),
    });
    console.log(`Done: ${result.deleted} deleted, ${result.failed} failed.`);
    if (result.failed > 0) process.exit(1);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
