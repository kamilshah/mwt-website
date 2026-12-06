// The deployable site artifact (specs/09 §2): the trial run records the exact build, including the pre-built Pages
// Functions bundle, and production (and the preview deploy) verify it before uploading it unchanged.
// These tests run the real record/verify code on a small artifact, the round trip Deploy Trial Site → Deploy Production.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { BUNDLE_FILES, record, verify } from '../../scripts/site-artifact.mjs';

const COMMIT = 'a'.repeat(40);
const RUN = '47542262516';
let dir;

function makeSite(root) {
  const files = {
    'index.html': '<h1>Home</h1>',
    'about-us/index.html': '<h1>About</h1>',
    '_headers': '/*\n  X-Frame-Options: DENY\n',
    '_worker.js/index.js': 'export default { fetch() { return new Response("ok"); } };\n',
    '_routes.json': '{"version":1,"include":["/api/contact"],"exclude":[]}\n',
  };
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, 'dist', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-artifact-'));
  makeSite(dir);
  record({ dir, commit: COMMIT, run: RUN });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

const check = (extra = {}) => verify({ dir, commit: COMMIT, run: RUN, requireBundle: true, ...extra });

describe('site artifact: record and verify (trial build → production promotion)', () => {
  it('records every file, including the Functions bundle, in sha256sum format', () => {
    const manifest = fs.readFileSync(path.join(dir, 'site-manifest.sha256'), 'utf8').trim().split('\n');
    assert.equal(manifest.length, 5);
    for (const file of BUNDLE_FILES) assert.ok(manifest.some((l) => l.endsWith(`  ./${file}`)), `${file} is in the manifest`);
    assert.ok(manifest.every((l) => /^[0-9a-f]{64} {2}\.\//.test(l)));
    assert.equal(fs.readFileSync(path.join(dir, 'site-commit.txt'), 'utf8'), `${COMMIT}\n`);
    assert.equal(fs.readFileSync(path.join(dir, 'site-run.txt'), 'utf8'), `${RUN}\n`);
  });

  it('accepts the unchanged artifact', () => {
    assert.deepEqual(check(), []);
  });

  it('rejects a changed Functions bundle or static file', () => {
    fs.appendFileSync(path.join(dir, 'dist/_worker.js/index.js'), '// changed\n');
    fs.writeFileSync(path.join(dir, 'dist/index.html'), '<h1>Changed</h1>');
    assert.deepEqual(check(), ['Changed file: _worker.js/index.js', 'Changed file: index.html']);
  });

  it('rejects a missing bundle, and an artifact recorded without one', () => {
    fs.rmSync(path.join(dir, 'dist/_worker.js'), { recursive: true });
    assert.deepEqual(check(), ['Missing file: _worker.js/index.js']);
    record({ dir, commit: COMMIT, run: RUN });
    assert.deepEqual(check(), ['The Functions bundle is not in the manifest: _worker.js/index.js']);
  });

  it('rejects extra files, including a second worker', () => {
    fs.writeFileSync(path.join(dir, 'dist/_worker.js/extra.js'), 'export const x = 1;');
    assert.deepEqual(check(), ['Extra file: _worker.js/extra.js']);
  });

  it('rejects an artifact from another commit or run, and bad expected values', () => {
    assert.deepEqual(check({ commit: 'b'.repeat(40) }), ['The artifact is from another commit.']);
    assert.deepEqual(check({ run: '1' }), ['The artifact is from another run.']);
    assert.match(check({ commit: 'main' })[0], /40-character/);
    assert.match(check({ run: '1; rm -rf /' })[0], /number/);
  });

  it('rejects symbolic links, unsafe names and unsafe manifest paths', () => {
    fs.symlinkSync('/etc/hostname', path.join(dir, 'dist/link'));
    assert.match(check().join(), /Symbolic link not allowed: link/);
    fs.rmSync(path.join(dir, 'dist/link'));

    fs.writeFileSync(path.join(dir, 'dist/bad\nname'), 'x');
    assert.match(check().join(), /Unsafe file name/);
    fs.rmSync(path.join(dir, 'dist/bad\nname'));

    const manifest = path.join(dir, 'site-manifest.sha256');
    fs.appendFileSync(manifest, `${'0'.repeat(64)}  ./../site-commit.txt\n${'0'.repeat(64)}  ./_headers\n`);
    const errors = check();
    assert.ok(errors.some((e) => e.startsWith('Unreadable or unsafe manifest line')), errors.join());
    assert.ok(errors.includes('Listed twice: _headers'), errors.join());
  });

  it('rejects an artifact without its metadata', () => {
    fs.rmSync(path.join(dir, 'site-run.txt'));
    assert.deepEqual(check(), ['The artifact is missing its commit, run or manifest file.']);
  });

  it('works as the command the workflows run, and fails the step on any problem', () => {
    const cli = (...args) => execFileSync(process.execPath, ['scripts/site-artifact.mjs', ...args], { encoding: 'utf8', stdio: 'pipe' });
    assert.match(cli('verify', '--dir', dir, '--commit', COMMIT, '--run', RUN, '--require-bundle'), /Verified/);
    fs.writeFileSync(path.join(dir, 'dist/_routes.json'), '{"version":1,"include":["/*"],"exclude":[]}');
    assert.throws(() => cli('verify', '--dir', dir, '--commit', COMMIT, '--run', RUN, '--require-bundle'), /Changed file: _routes\.json/);
  });
});
