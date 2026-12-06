#!/usr/bin/env node
// Records and verifies a deployable site artifact (specs/09 §2).
//
// The artifact is a folder holding:
//   dist/                 the static site plus the pre-built Pages Functions bundle (dist/_worker.js/, dist/_routes.json)
//   site-commit.txt       the commit the build came from
//   site-run.txt          the workflow run that built it
//   site-manifest.sha256  a SHA-256 checksum for every file under dist/ ("<hex>  ./<path>", the sha256sum format)
//
// `record` writes the three metadata files after a build. `verify` checks an artifact before it is deployed: the
// commit and run match what GitHub's API says, every file matches its checksum, nothing is missing or extra, there
// are no symbolic links or unsafe paths, and (with --require-bundle) the Functions bundle is present and listed.
// It only reads files and computes hashes; it never runs anything from the artifact.
//
// Usage:
//   node scripts/site-artifact.mjs record --dir <artifact folder> --commit <sha> --run <run id>
//   node scripts/site-artifact.mjs verify --dir <artifact folder> --commit <sha> --run <run id> [--require-bundle]

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const BUNDLE_FILES = ['_worker.js/index.js', '_routes.json'];
const SHA_RE = /^[0-9a-f]{40}$/;
const RUN_RE = /^[0-9]{1,20}$/;
const LINE_RE = /^([0-9a-f]{64}) {2}\.\/(.+)$/;
const MAX_FILES = 20000;

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** Lists every entry under dir as POSIX relative paths; throws on a symbolic link or anything that isn't a file or folder. */
export function listFiles(dir) {
  const files = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      // Names are printed in the log, so control characters (which could forge workflow commands) are refused.
      if (/[\u0000-\u001f\u007f\\]/.test(entry.name)) throw new Error(`Unsafe file name: ${JSON.stringify(entry.name)}`);
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new Error(`Symbolic link not allowed: ${child}`);
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files.push(child);
      else throw new Error(`Not a regular file: ${child}`);
      if (files.length > MAX_FILES) throw new Error(`More than ${MAX_FILES} files.`);
    }
  };
  walk('');
  return files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** A manifest path must be relative, use "/" and never step outside dist. */
function safePath(p) {
  if (!p || p.startsWith('/') || p.includes('\\') || p.includes('\0')) return false;
  return p.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

export function record({ dir, commit, run }) {
  if (!SHA_RE.test(commit ?? '')) throw new Error('The commit must be a full 40-character commit ID.');
  if (!RUN_RE.test(run ?? '')) throw new Error('The run ID must be a number.');
  const dist = path.join(dir, 'dist');
  const lines = listFiles(dist).map((f) => `${sha256(path.join(dist, f))}  ./${f}`);
  if (!lines.length) throw new Error('dist is empty.');
  fs.writeFileSync(path.join(dir, 'site-commit.txt'), `${commit}\n`);
  fs.writeFileSync(path.join(dir, 'site-run.txt'), `${run}\n`);
  fs.writeFileSync(path.join(dir, 'site-manifest.sha256'), `${lines.join('\n')}\n`);
  return { files: lines.length };
}

/** Returns a list of problems; an empty list means the artifact is exactly what was recorded. */
export function verify({ dir, commit, run, requireBundle = false }) {
  const errors = [];
  if (!SHA_RE.test(commit ?? '')) return ['The expected commit must be a full 40-character commit ID.'];
  if (!RUN_RE.test(run ?? '')) return ['The expected run ID must be a number.'];
  const read = (name) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file) || !fs.lstatSync(file).isFile()) return null;
    return fs.readFileSync(file, 'utf8');
  };
  const recordedCommit = read('site-commit.txt');
  const recordedRun = read('site-run.txt');
  const manifest = read('site-manifest.sha256');
  if (recordedCommit === null || recordedRun === null || manifest === null) return ['The artifact is missing its commit, run or manifest file.'];
  if (recordedCommit.trim() !== commit) errors.push('The artifact is from another commit.');
  if (recordedRun.trim() !== run) errors.push('The artifact is from another run.');

  const dist = path.join(dir, 'dist');
  let actual;
  try {
    actual = listFiles(dist);
  } catch (err) {
    return [...errors, err.message];
  }

  const listed = new Map();
  for (const line of manifest.split('\n').filter(Boolean)) {
    const m = LINE_RE.exec(line);
    if (!m || !safePath(m[2]) || /[\u0000-\u001f\u007f]/.test(m[2])) {
      errors.push(`Unreadable or unsafe manifest line: ${JSON.stringify(line.slice(0, 120))}`);
      continue;
    }
    if (listed.has(m[2])) errors.push(`Listed twice: ${m[2]}`);
    listed.set(m[2], m[1]);
  }
  if (!listed.size) errors.push('The manifest is empty.');

  const present = new Set(actual);
  for (const [file, hash] of listed) {
    if (!present.has(file)) errors.push(`Missing file: ${file}`);
    else if (sha256(path.join(dist, file)) !== hash) errors.push(`Changed file: ${file}`);
  }
  for (const file of actual) if (!listed.has(file)) errors.push(`Extra file: ${file}`);
  if (requireBundle) for (const file of BUNDLE_FILES) if (!listed.has(file)) errors.push(`The Functions bundle is not in the manifest: ${file}`);
  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const [command, ...args] = process.argv.slice(2);
  const value = (flag) => {
    const i = args.indexOf(flag);
    return i !== -1 ? args[i + 1] : undefined;
  };
  const options = { dir: value('--dir'), commit: value('--commit'), run: value('--run'), requireBundle: args.includes('--require-bundle') };
  try {
    if (!options.dir) throw new Error('--dir is required.');
    if (command === 'record') {
      const { files } = record(options);
      console.log(`Recorded ${files} files for commit ${options.commit}, run ${options.run}.`);
    } else if (command === 'verify') {
      const errors = verify(options);
      if (errors.length) {
        for (const e of errors.slice(0, 50)) console.error(`::error::${e}`);
        process.exit(1);
      }
      console.log(`Verified: every file matches commit ${options.commit}, run ${options.run}.`);
    } else {
      throw new Error('Usage: site-artifact.mjs record|verify --dir <folder> --commit <sha> --run <id> [--require-bundle]');
    }
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
}
