// T-039: the Apps Script deployment workflow is manual, approved and careful with credentials, and the deploy
// script only ever replaces the code, keeps the live manifest and redeploys the existing web app. clasp is faked.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { CLASP, compare, execute, liveCodeFile, parseVersion, readInputs } from '../../scripts/apps-script-deploy.mjs';

const workflow = readFileSync('.github/workflows/deploy-apps-script.yml', 'utf8');
const ID = 'A'.repeat(40);
const DEP = 'D'.repeat(45);
const ENV = { SCRIPT: 'queries', MODE: 'deploy', SCRIPT_ID: ID, DEPLOYMENT_ID: DEP, CLASP_AUTH: '/tmp/clasprc.json', GITHUB_SHA: 'abcdef1234567890' };

describe('Deploy Apps Script workflow (T-039)', () => {
  it('runs only when started by hand: never on push, schedule or pull request', () => {
    const on = workflow.split(/\n(?:permissions|env|concurrency|jobs):/)[0];
    assert.match(on, /^\s+workflow_dispatch:/m);
    assert.doesNotMatch(on, /^\s+(push|pull_request|pull_request_target|schedule|workflow_run|release):/m);
  });

  it('runs queries deployments in the approved "apps-script" environment, with a read-only token (Gift Aid: check-deploy-gates.test.mjs)', () => {
    assert.match(workflow, /^\s+environment: apps-script$/m);
    assert.match(workflow, /^permissions:\n\s+contents: read$/m);
  });

  it('uses the Google credentials only to write a private file, and always removes it', () => {
    const uses = [...workflow.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(uses)], ['CLASP_CREDENTIALS']);
    const steps = workflow.split('- name: Write Google credentials').slice(1).map((s) => s.split('- name:')[0]);
    assert.equal(steps.length, 2, 'one per script');
    for (const step of steps) {
      assert.match(step, /umask 077/);
      assert.match(step, /printf '%s' "\$CLASP_CREDENTIALS" > "\$RUNNER_TEMP\/clasprc\.json"/);
    }
    assert.doesNotMatch(workflow, /set -x|echo "\$CLASP_CREDENTIALS|cat .*clasprc/);
    const cleanups = workflow.split('- name: Remove Google credentials').slice(1);
    assert.equal(cleanups.length, 2, 'one per script');
    for (const cleanup of cleanups) {
      assert.match(cleanup, /if: always\(\)/);
      assert.match(cleanup, /rm -f "\$RUNNER_TEMP\/clasprc\.json"/);
    }
  });

  it('pins clasp to an exact version', () => {
    assert.match(CLASP, /^@google\/clasp@\d+\.\d+\.\d+$/);
  });
});

describe('apps-script-deploy.mjs inputs', () => {
  it('accepts a complete deploy and refuses anything missing or malformed', () => {
    assert.equal(readInputs(ENV).source, 'integrations/google-sheet/Code.gs');
    assert.equal(readInputs({ ...ENV, SCRIPT: 'gift-aid' }).source, 'integrations/google-sheet/GiftAid.gs');
    assert.throws(() => readInputs({ ...ENV, SCRIPT: 'other' }), /script must be/);
    assert.throws(() => readInputs({ ...ENV, MODE: 'push' }), /mode must be/);
    assert.throws(() => readInputs({ ...ENV, SCRIPT_ID: '' }), /QUERIES_SCRIPT_ID is missing/);
    assert.throws(() => readInputs({ ...ENV, DEPLOYMENT_ID: 'x; rm -rf /' }), /QUERIES_DEPLOYMENT_ID is missing or malformed/);
    assert.throws(() => readInputs({ ...ENV, MODE: 'rollback', VERSION: 'latest' }), /rollback needs version/);
    assert.throws(() => readInputs({ ...ENV, CLASP_AUTH: '' }), /credentials/);
    assert.equal(readInputs({ ...ENV, MODE: 'check', DEPLOYMENT_ID: '' }).mode, 'check', 'check needs no deployment id');
  });

  it('reads the new version from clasp output, and finds the one live code file', () => {
    assert.equal(parseVersion('{"versionNumber":12}'), 12);
    assert.equal(parseVersion('Created version 7.'), 7);
    assert.throws(() => parseVersion('nothing'));
    assert.equal(liveCodeFile(['appsscript.json', 'Code.js']), 'Code.js');
    assert.throws(() => liveCodeFile(['appsscript.json', 'Code.js', 'Other.js']), /exactly one code file/);
    assert.throws(() => liveCodeFile(['Code.js']), /manifest/);
  });

  it('compares without returning any code', () => {
    assert.equal(compare('a\nb\n', 'a\nb').same, true);
    const diff = compare('function secretThing() {}', 'function other() {}');
    assert.equal(diff.same, false);
    assert.doesNotMatch(diff.summary, /secretThing|other\(/);
  });
});

/** A fake clasp: "pull" writes a live project into the work dir; records every call. */
function fakeClasp({ liveCode = 'old code', manifest = '{"webapp":{"access":"ANYONE_ANONYMOUS"}}' } = {}) {
  const calls = [];
  const run = (args, cwd) => {
    calls.push(args);
    const cmd = args.find((a) => !a.startsWith('-') && a !== '/tmp/clasprc.json');
    if (cmd === 'pull') {
      writeFileSync(path.join(cwd, 'appsscript.json'), manifest);
      writeFileSync(path.join(cwd, 'Code.js'), liveCode);
    }
    if (cmd === 'push') run.pushed = { code: readFileSync(path.join(cwd, 'Code.js'), 'utf8'), manifest: readFileSync(path.join(cwd, 'appsscript.json'), 'utf8') };
    return cmd === 'create-version' ? '{"versionNumber":5}' : '';
  };
  return Object.assign(run, { calls });
}
const commands = (calls) => calls.map((a) => a.filter((x) => !['-A', '/tmp/clasprc.json', '--json'].includes(x))[0]);

describe('apps-script-deploy.mjs execution', () => {
  const plan = (mode, extra = {}) => readInputs({ ...ENV, MODE: mode, ...extra });
  const work = () => mkdtempSync(path.join(os.tmpdir(), 'clasp-test-'));

  it('check: pulls and compares, and changes nothing', () => {
    const clasp = fakeClasp();
    const log = execute(plan('check'), { run: clasp, workDir: work() });
    assert.deepEqual(commands(clasp.calls), ['pull']);
    assert.match(log.join('\n'), /differs from the repository/);
  });

  it('deploy: replaces only the code, keeps the live manifest, versions and redeploys the same web app', () => {
    const clasp = fakeClasp();
    execute(plan('deploy'), { run: clasp, workDir: work() });
    assert.deepEqual(commands(clasp.calls), ['pull', 'push', 'create-version', 'update-deployment']);
    assert.equal(clasp.pushed.code, readFileSync('integrations/google-sheet/Code.gs', 'utf8'));
    assert.equal(clasp.pushed.manifest, '{"webapp":{"access":"ANYONE_ANONYMOUS"}}', 'live manifest untouched');
    assert.deepEqual(clasp.calls.at(-1).slice(-5), [DEP, '-V', '5', '-d', 'repository abcdef123456']);
    assert.ok(clasp.calls.every((a) => a[0] === '-A' && a[1] === '/tmp/clasprc.json'), 'every call uses the credentials file');
  });

  it('deploy: does nothing when the live code already matches', () => {
    const clasp = fakeClasp({ liveCode: readFileSync('integrations/google-sheet/Code.gs', 'utf8') });
    execute(plan('deploy'), { run: clasp, workDir: work() });
    assert.deepEqual(commands(clasp.calls), ['pull']);
  });

  it('deploy: refuses a live project with more than one code file, before pushing anything', () => {
    const clasp = fakeClasp();
    const run = (args, cwd) => {
      const out = clasp(args, cwd);
      if (args.includes('pull')) writeFileSync(path.join(cwd, 'Extra.js'), 'x');
      return out;
    };
    assert.throws(() => execute(plan('deploy'), { run, workDir: work() }), /exactly one code file/);
    assert.deepEqual(commands(clasp.calls), ['pull']);
  });

  it('rollback: only points the web app at the earlier version', () => {
    const clasp = fakeClasp();
    execute(plan('rollback', { VERSION: '3' }), { run: clasp, workDir: work() });
    assert.deepEqual(commands(clasp.calls), ['update-deployment']);
    assert.deepEqual(clasp.calls[0].slice(3, 6), [DEP, '-V', '3']);
  });
});
