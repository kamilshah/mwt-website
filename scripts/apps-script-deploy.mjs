#!/usr/bin/env node
// T-039: controlled deployment of the two Google Apps Script projects with clasp, run only by the manual,
// approved workflow .github/workflows/deploy-apps-script.yml (docs/APPS-SCRIPT-DEPLOY.md).
//
// Modes:
//  - check:    pull the live project and report whether its code matches the repository. Changes nothing.
//  - deploy:   pull the live project, replace its one code file with the repository's, keep the live manifest
//              (appsscript.json, which holds the web-app access settings), push, create a version, and point the
//              existing web-app deployment at it, so its URL doesn't change.
//  - rollback: point the existing web-app deployment at an earlier version. Changes no code.
// The Google credentials file is created and removed by the workflow; this script never prints it, nor any
// file contents. Exit code 1 with a clear message on any refusal.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CLASP = '@google/clasp@3.4.1';
export const SCRIPTS = {
  queries: { source: 'integrations/google-sheet/Code.gs', idVar: 'QUERIES_SCRIPT_ID', deploymentVar: 'QUERIES_DEPLOYMENT_ID' },
  'gift-aid': { source: 'integrations/google-sheet/GiftAid.gs', idVar: 'GIFTAID_SCRIPT_ID', deploymentVar: 'GIFTAID_DEPLOYMENT_ID' },
};
const MODES = ['check', 'deploy', 'rollback'];
const ID = /^[A-Za-z0-9_-]{20,120}$/;
const CODE_FILE = /\.(gs|js)$/;

/** Checks the workflow's inputs. Returns the plan, or throws with a message safe to show. */
export function readInputs(env) {
  const script = SCRIPTS[env.SCRIPT];
  if (!script) throw new Error(`script must be one of: ${Object.keys(SCRIPTS).join(', ')}`);
  if (!MODES.includes(env.MODE)) throw new Error(`mode must be one of: ${MODES.join(', ')}`);
  const scriptId = env.SCRIPT_ID ?? '';
  const deploymentId = env.DEPLOYMENT_ID ?? '';
  if (!ID.test(scriptId)) throw new Error(`${script.idVar} is missing or malformed (set it in the script's GitHub environment)`);
  if (env.MODE !== 'check' && !ID.test(deploymentId)) throw new Error(`${script.deploymentVar} is missing or malformed (set it in the script's GitHub environment)`);
  let version;
  if (env.MODE === 'rollback') {
    version = Number(env.VERSION);
    if (!Number.isInteger(version) || version < 1) throw new Error('rollback needs version: the earlier version number to redeploy');
  }
  if (!env.CLASP_AUTH) throw new Error('the credentials file path is missing');
  const sha = /^[0-9a-f]{7,40}$/.test(env.GITHUB_SHA ?? '') ? env.GITHUB_SHA.slice(0, 12) : 'unknown';
  return { name: env.SCRIPT, mode: env.MODE, source: script.source, scriptId, deploymentId, version, auth: env.CLASP_AUTH, sha };
}

/** The one code file in a pulled project. Refuses if there are several: the repository holds one per project. */
export function liveCodeFile(files) {
  const code = files.filter((f) => CODE_FILE.test(f));
  if (code.length !== 1) throw new Error(`expected exactly one code file in the live project, found ${code.length}: ${code.join(', ') || 'none'}`);
  if (!files.includes('appsscript.json')) throw new Error('the live project has no appsscript.json manifest');
  return code[0];
}

/** The version number from clasp's create-version output (JSON or text). */
export function parseVersion(output) {
  try {
    const data = JSON.parse(output);
    if (Number.isInteger(data?.versionNumber)) return data.versionNumber;
  } catch {
    // not JSON
  }
  const m = /version\D*(\d+)/i.exec(String(output));
  if (!m) throw new Error('could not read the new version number from clasp');
  return Number(m[1]);
}

/** Line-level comparison without printing any content (the logs of a public repository are public). */
export function compare(live, repo) {
  const a = live.replace(/\r\n/g, '\n').trimEnd();
  const b = repo.replace(/\r\n/g, '\n').trimEnd();
  if (a === b) return { same: true, summary: 'the live code matches the repository' };
  const la = new Set(a.split('\n'));
  const lb = new Set(b.split('\n'));
  const removed = [...la].filter((l) => !lb.has(l)).length;
  const added = [...lb].filter((l) => !la.has(l)).length;
  return { same: false, summary: `the live code differs from the repository (about ${added} lines added, ${removed} removed by deploying)` };
}

function defaultRun(args, cwd) {
  return execFileSync('npx', ['--yes', CLASP, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Carries out the plan. `run(args, cwd)` runs clasp; injectable for tests. Returns lines for the job summary. */
export function execute(plan, { run = defaultRun, repoRoot = process.cwd(), workDir = mkdtempSync(path.join(os.tmpdir(), 'clasp-')) } = {}) {
  const log = [`Apps Script ${plan.name}: ${plan.mode} (repository ${plan.sha})`];
  const auth = ['-A', plan.auth];
  try {
    if (plan.mode === 'rollback') {
      run([...auth, 'update-deployment', plan.deploymentId, '-V', String(plan.version), '-d', `rollback to version ${plan.version} (${plan.sha})`], workDir);
      log.push(`The web app now serves version ${plan.version}. The code that timed triggers run is unchanged: deploy the matching commit if that also needs to go back.`);
      return log;
    }
    writeFileSync(path.join(workDir, '.clasp.json'), JSON.stringify({ scriptId: plan.scriptId, rootDir: '.' }));
    run([...auth, 'pull'], workDir);
    const files = readdirSync(workDir).filter((f) => f !== '.clasp.json');
    const target = liveCodeFile(files);
    const repoCode = readFileSync(path.join(repoRoot, plan.source), 'utf8');
    const result = compare(readFileSync(path.join(workDir, target), 'utf8'), repoCode);
    log.push(`Live code file: ${target}. ${result.summary}.`);
    if (plan.mode === 'check') return log;
    if (result.same) {
      log.push('Nothing to deploy.');
      return log;
    }
    writeFileSync(path.join(workDir, target), repoCode);
    run([...auth, 'push', '--force'], workDir);
    const version = parseVersion(run([...auth, '--json', 'create-version', `repository ${plan.sha}`], workDir));
    run([...auth, 'update-deployment', plan.deploymentId, '-V', String(version), '-d', `repository ${plan.sha}`], workDir);
    log.push(`Pushed, created version ${version} and pointed the web app at it. Previous versions stay available for rollback.`);
    log.push('If the script\'s schedules changed, run setup once in the Apps Script editor.');
    return log;
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  try {
    const plan = readInputs(process.env);
    const lines = execute(plan);
    console.log(lines.join('\n'));
    if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.map((l) => `- ${l}`).join('\n')}\n`, { flag: 'a' });
  } catch (error) {
    // clasp's own error output may include request details: show only our message or a fixed one.
    const message = error instanceof Error && !('stderr' in error) ? error.message : 'clasp failed (details withheld from the public log; run locally to see them)';
    console.error(`::error::${message}`);
    process.exit(1);
  }
}
