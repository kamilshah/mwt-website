// T-033: dependency hygiene. Exact versions, SHA-pinned actions, Dependabot for both, and the
// workflows that need secrets or a write token skip Dependabot PRs instead of failing on them.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const workflows = readdirSync('.github/workflows').filter((f) => f.endsWith('.yml'));
const read = (f) => readFileSync(`.github/workflows/${f}`, 'utf8');
const dependabot = readFileSync('.github/dependabot.yml', 'utf8');
const SKIP_DEPENDABOT = "github.event.pull_request.user.login != 'dependabot[bot]'";

describe('dependency pinning', () => {
  it('pins every npm dependency to an exact version that matches the lockfile', () => {
    for (const group of ['dependencies', 'devDependencies']) {
      for (const [name, version] of Object.entries(pkg[group] ?? {})) {
        assert.match(version, /^\d+\.\d+\.\d+(-[\w.]+)?$/, `${name} must be an exact version, not ${version}`);
        assert.equal(lock.packages[''][group][name], version, `package-lock.json root entry for ${name}`);
        assert.equal(lock.packages[`node_modules/${name}`]?.version, version, `installed version of ${name}`);
      }
    }
  });

  it('pins every action to a full commit SHA with a version comment', () => {
    for (const f of workflows) {
      for (const line of read(f).split('\n')) {
        const m = line.match(/^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/);
        if (!m || m[1].startsWith('./')) continue;
        assert.match(m[1], /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${f}: ${m[1]} must be pinned to a commit SHA`);
        assert.match(m[2], /#\s*v\d/, `${f}: ${m[1]} needs a "# vX.Y.Z" comment so Dependabot can update it`);
      }
    }
  });
});

describe('Dependabot', () => {
  it('updates npm and GitHub Actions monthly, grouped (T-059)', () => {
    assert.match(dependabot, /^version: 2$/m);
    for (const eco of ['npm', 'github-actions']) assert.match(dependabot, new RegExp(`package-ecosystem: ${eco}\\n`));
    // npm at the root and in tools/deploy (the pinned deploy toolchain, T-034), and GitHub Actions.
    assert.equal(dependabot.match(/interval: monthly/g)?.length, 3);
    assert.equal(dependabot.match(/^ {4}groups:$/gm)?.length, 3);
    assert.match(dependabot, /package-ecosystem: npm\n\s+directory: \/tools\/deploy\n/);
    assert.match(dependabot, /versioning-strategy: increase/);
    assert.match(dependabot, /dependency-name: typescript\n\s+update-types: \[version-update:semver-major\]/, 'TypeScript majors held until typescript-eslint supports them');
  });

  it('skips the jobs that need secrets or post comments on Dependabot PRs', () => {
    const bop = read('build-on-pass.yml');
    // The preview is packaged in the build job and deployed by Deploy Preview (T-034); both skip Dependabot.
    const preview = bop.slice(bop.indexOf('- name: Build the Pages Functions bundle (preview)'));
    assert.ok(preview.split('\n')[1].includes(SKIP_DEPENDABOT), 'preview build');
    assert.ok(read('deploy-preview.yml').includes('.user.login != \\"dependabot[bot]\\"'), 'preview deploy');
    const report = bop.slice(bop.indexOf('  report:'));
    const commentStep = report.slice(report.indexOf('- name: Post or update the PR comment'));
    assert.ok(commentStep.split('\n').slice(0, 4).join('\n').includes(SKIP_DEPENDABOT), 'quality report comment');
    assert.ok(read('ai-pr-reviewer.yml').includes(SKIP_DEPENDABOT), 'AI review');
    assert.ok(bop.slice(bop.indexOf('  ai-spellcheck:')).split('runs-on:')[0].includes(SKIP_DEPENDABOT), 'AI spell check');
  });

  it('still runs every test, the build and the privacy scan on Dependabot PRs', () => {
    const bop = read('build-on-pass.yml');
    for (const job of ['verify', 'build', 'e2e']) {
      const start = bop.indexOf(`\n  ${job}:\n`);
      assert.ok(start > 0, `job ${job} exists`);
      const header = bop.slice(start, bop.indexOf('steps:', start));
      assert.ok(!header.includes('dependabot'), `${job} must not skip Dependabot`);
    }
  });
});
