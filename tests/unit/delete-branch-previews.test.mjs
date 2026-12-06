import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deleteBranchPreviews, deleteStalePreviews } from '../../scripts/delete-branch-previews.mjs';

const BRANCH = 'feat/example';
const deployment = (id, branch, environment = 'preview') => ({ id, environment, deployment_trigger: { metadata: { branch } } });

/** Fake Cloudflare API: two pages of deployments; records DELETE calls. */
function fakeCloudflare({ deleteStatus = 200, listStatus = 200 } = {}) {
  const pages = [
    [deployment('aaaa1111-0000', BRANCH), deployment('bbbb2222-0000', 'other-branch'), deployment('cccc3333-0000', BRANCH)],
    [deployment('dddd4444-0000', BRANCH), deployment('eeee5555-0000', BRANCH, 'production')],
  ];
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: init.headers?.Authorization });
    if ((init.method ?? 'GET') === 'GET') {
      const page = Number(new URL(url).searchParams.get('page'));
      return { ok: listStatus === 200, status: listStatus, json: async () => ({ result: pages[page - 1] ?? [], result_info: { total_pages: 2 } }) };
    }
    return { ok: deleteStatus === 200, status: deleteStatus };
  };
  return { fetchImpl, calls };
}

const base = { accountId: 'acct', token: 'secret-token', project: 'mwt-website-preview', branch: BRANCH };

describe('deleteBranchPreviews', () => {
  it('deletes only this branch’s preview deployments, across all pages, with force', async () => {
    const { fetchImpl, calls } = fakeCloudflare();
    const lines = [];
    const result = await deleteBranchPreviews({ ...base, fetchImpl, log: (l) => lines.push(l) });
    assert.deepEqual(result, { found: 3, deleted: 3, failed: 0 });
    const deletes = calls.filter((c) => c.method === 'DELETE').map((c) => c.url);
    assert.deepEqual(
      deletes.map((u) => u.split('/deployments/')[1]),
      ['aaaa1111-0000?force=true', 'cccc3333-0000?force=true', 'dddd4444-0000?force=true'],
    );
    assert.ok(calls.every((c) => c.auth === 'Bearer secret-token'));
    assert.ok(!lines.join('\n').includes('secret-token'), 'token is never logged');
  });

  it('never deletes production deployments or other branches', async () => {
    const { fetchImpl, calls } = fakeCloudflare();
    await deleteBranchPreviews({ ...base, fetchImpl, log: () => {} });
    const deleted = calls.filter((c) => c.method === 'DELETE').map((c) => c.url).join(' ');
    assert.ok(!deleted.includes('eeee5555'), 'production deployment kept');
    assert.ok(!deleted.includes('bbbb2222'), 'other branch kept');
  });

  it('supports a dry run', async () => {
    const { fetchImpl, calls } = fakeCloudflare();
    const result = await deleteBranchPreviews({ ...base, fetchImpl, dryRun: true, log: () => {} });
    assert.deepEqual(result, { found: 3, deleted: 0, failed: 0 });
    assert.equal(calls.filter((c) => c.method === 'DELETE').length, 0);
  });

  it('reports failed deletions and list errors', async () => {
    const failing = fakeCloudflare({ deleteStatus: 500 });
    assert.deepEqual(await deleteBranchPreviews({ ...base, fetchImpl: failing.fetchImpl, log: () => {} }), { found: 3, deleted: 0, failed: 3 });
    const listError = fakeCloudflare({ listStatus: 403 });
    await assert.rejects(deleteBranchPreviews({ ...base, fetchImpl: listError.fetchImpl, log: () => {} }), /HTTP 403/);
  });

  it('daily cleanup: deletes previews only for branches without an open pull request, never main or production', async () => {
    const pages = [[
      deployment('aaaa1111-0000', 'open-pr'),
      deployment('bbbb2222-0000', 'merged-pr'),
      deployment('cccc3333-0000', 'main'),
      deployment('dddd4444-0000', 'merged-pr', 'production'),
      deployment('eeee5555-0000', 'closed-pr'),
    ]];
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET' });
      if ((init.method ?? 'GET') === 'GET') return { ok: true, status: 200, json: async () => ({ result: pages[0], result_info: { total_pages: 1 } }) };
      return { ok: true, status: 200 };
    };
    const lines = [];
    const result = await deleteStalePreviews({ accountId: 'acct', token: 'secret-token', project: 'mwt-website-preview', keepBranches: ['open-pr'], fetchImpl, log: (l) => lines.push(l) });
    assert.deepEqual(result, { found: 2, deleted: 2, failed: 0, branches: 2 });
    const deleted = calls.filter((c) => c.method === 'DELETE').map((c) => c.url.split('/deployments/')[1]);
    assert.deepEqual(deleted, ['bbbb2222-0000?force=true', 'eeee5555-0000?force=true']);
    assert.ok(!lines.join('\n').includes('secret-token'), 'token is never logged');
    assert.ok(!lines.join('\n').includes('merged-pr'), 'branch names are not logged');
  });

  it('daily cleanup refuses to run without credentials or the open-branch list', async () => {
    const { fetchImpl } = fakeCloudflare();
    await assert.rejects(deleteStalePreviews({ accountId: 'acct', token: '', project: 'p', keepBranches: [], fetchImpl }), /required/);
    await assert.rejects(deleteStalePreviews({ accountId: 'acct', token: 't', project: 'p', fetchImpl }), /open pull-request branches/);
  });

  it('refuses to run without credentials, without a branch, or for main', async () => {
    const { fetchImpl } = fakeCloudflare();
    await assert.rejects(deleteBranchPreviews({ ...base, token: '', fetchImpl }), /required/);
    await assert.rejects(deleteBranchPreviews({ ...base, branch: '', fetchImpl }), /branch/);
    await assert.rejects(deleteBranchPreviews({ ...base, branch: 'main', fetchImpl }), /main/);
  });
});
