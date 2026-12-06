#!/usr/bin/env node
// Spec lint: keeps the documents AI agents work from (specs/, AGENTS.md, GEMINI.md, skills/, docs/, README)
// in step with the code, so agents never build from stale instructions.
//   1. Repository paths written in backticks or in directory trees must exist, unless the line says
//      the thing is planned (planned, [TBD], not built, deferred, later phase).
//   2. Retired facts (removed Qurbani funds, Ramadan 2026, the old Fidya rate and nisab) may only appear
//      where the text says they were removed, renamed or redirected; specs/00 (old-site record) is exempt.
//   3. The fund table in specs/04 must list exactly the funds in content/funds.json, and a fund count written in
//      words ("13 funds", "the 12 canonical funds") must match it (stale "12" fixed, #113, owner 2026-12-06).
//   4. Every task in specs/11 has a recognised status.
// Usage: node scripts/spec-lint.mjs   (exit 1 and a list of problems when anything is out of step)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOTS = ['app/', 'components/', 'lib/', 'scripts/', 'functions/', 'content/', 'public/', 'tests/', 'docs/', 'integrations/', '.github/', 'skills/'];
// Generated at build time and git-ignored: they exist locally but never in a clean checkout, so they are
// not checked (otherwise the lint would pass locally and fail in CI).
const GENERATED = ['public/img', 'out', 'dist', '.next', '.lighthouseci', 'node_modules', 'test-results', 'playwright-report'];
const PLANNED = /\b(planned|not built|not yet built|deferred|later phase|future)\b|\[TBD/i;
const RETIRED = [
  { re: /Qurbani|1-part-cow|goat-sheep/i, label: 'removed Qurbani funds' },
  { re: /Ramadan 2026|ramadan-2026/i, label: 'Ramadan 2026 (renamed Ramadan 2027)' },
  { re: /£6 per day|£6\/day|£180\b/, label: 'old Fidya rate (now £7/day, £210)' },
  { re: /£379\.66/, label: 'old nisab figure (now ≈£651.55 as of 30 Nov 2026)' },
];
const RETIRED_CONTEXT = /\b(removed?|removing|redirect|renamed?|drop|legacy|old|retired|previous|historic|crawl|replace|instead|was|no Qurbani|not publish|never)/i;
// Narrower than RETIRED_CONTEXT: a fund count is only historic when the line says so in the past tense.
const COUNT_HISTORY = /\b(was|were|had|previously|formerly|old site)\b/i;
const TASK_STATUS = /^(Todo|In progress|Blocked\b.*|Done\b.*)$/;

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.md')) out.push(p);
  }
  return out;
}

export function documents(root = '.') {
  const docs = [...walk(path.join(root, 'specs')), ...walk(path.join(root, 'skills')), ...walk(path.join(root, 'docs'))];
  for (const f of ['AGENTS.md', 'GEMINI.md', 'README.md']) if (existsSync(path.join(root, f))) docs.push(path.join(root, f));
  return docs.sort();
}

const isGenerated = (p) => GENERATED.some((g) => p === g || p.startsWith(`${g}/`));
const isRepoPath = (p) => ROOTS.some((r) => p.startsWith(r)) && !isGenerated(p) && !/[<>*{}[\]…|]/.test(p) && !/\s/.test(p);

/** Paths in backticks that do not exist. */
export function missingPaths(text, root = '.') {
  const problems = [];
  text.split('\n').forEach((line, i) => {
    if (PLANNED.test(line)) return;
    for (const m of line.matchAll(/`([^`]+)`/g)) {
      const p = m[1].replace(/[),.:;]+$/, '').split('#')[0];
      if (isRepoPath(p) && !existsSync(path.join(root, p))) problems.push({ line: i + 1, message: `path does not exist: ${p}` });
    }
  });
  return problems;
}

/** Entries of ```text directory trees (├── / └──) that do not exist. */
export function missingTreeEntries(text, root = '.') {
  const problems = [];
  const lines = text.split('\n');
  let inTree = false;
  const stack = [];
  lines.forEach((line, i) => {
    if (/^```text\s*$/.test(line)) {
      inTree = true;
      stack.length = 0;
      return;
    }
    if (inTree && /^```/.test(line)) {
      inTree = false;
      return;
    }
    if (!inTree) return;
    if (/^#{1,6} /.test(line)) problems.push({ line: i + 1, message: 'heading inside a directory tree: the code block above is not closed' });
    const top = line.match(/^([a-z0-9._-]+\/)\s*(#.*)?$/i);
    if (top) {
      stack.length = 0;
      stack[0] = top[1].replace(/\/$/, '');
      if (!existsSync(path.join(root, stack[0])) && !PLANNED.test(line)) problems.push({ line: i + 1, message: `tree entry does not exist: ${stack[0]}/` });
      return;
    }
    const m = line.match(/^((?:│   |    )*)(?:├── |└── )([^\s#]+)\s*(#.*)?$/);
    if (!m) return;
    const depth = m[1].length / 4 + 1;
    stack.length = depth;
    stack[depth] = m[2].replace(/\/$/, '');
    const full = stack.filter(Boolean).join('/');
    if (!existsSync(path.join(root, full)) && !PLANNED.test(line)) problems.push({ line: i + 1, message: `tree entry does not exist: ${full}` });
  });
  if (inTree) problems.push({ line: lines.length, message: 'directory tree code block is not closed' });
  return problems;
}

export function retiredFacts(text, file) {
  if (/00-existing-site-content\.md$/.test(file)) return [];
  const problems = [];
  text.split('\n').forEach((line, i) => {
    for (const { re, label } of RETIRED) {
      if (re.test(line) && !RETIRED_CONTEXT.test(line)) problems.push({ line: i + 1, message: `mentions ${label} as if current` });
    }
  });
  return problems;
}

export function fundTableMismatch(specText, funds) {
  const rows = [...specText.matchAll(/^\| ([^|]+?) \| `([a-z0-9-]+)` \|/gm)].map((m) => ({ name: m[1].trim(), slug: m[2] }));
  const want = funds.map((f) => `${f.name}|${f.slug}`).sort();
  const got = rows.map((r) => `${r.name}|${r.slug}`).sort();
  const problems = [];
  for (const w of want) if (!got.includes(w)) problems.push({ line: 0, message: `fund missing from the table: ${w.replace('|', ' / ')}` });
  for (const g of got) if (!want.includes(g)) problems.push({ line: 0, message: `table lists a fund that is not in content/funds.json: ${g.replace('|', ' / ')}` });
  return problems;
}

/** A number of funds written in a document ("13 funds", "the 12 canonical funds") must equal the catalogue's. */
export function fundCountProblems(text, count, file = '') {
  if (/00-existing-site-content\.md$/.test(file)) return [];
  const problems = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\b(\d+) (?:canonical |current )?funds\b/gi)) {
      if (Number(m[1]) !== count && !COUNT_HISTORY.test(line)) problems.push({ line: i + 1, message: `says ${m[0]}, but content/funds.json has ${count}` });
    }
  });
  return problems;
}

export function taskStatusProblems(specText) {
  const problems = [];
  specText.split('\n').forEach((line, i) => {
    const m = line.match(/^\| (T-\d{3}) \|.*\| ([^|]+) \|$/);
    if (m && !TASK_STATUS.test(m[2].trim())) problems.push({ line: i + 1, message: `${m[1]} has an unrecognised status: ${m[2].trim()}` });
  });
  return problems;
}

export function lint(root = '.') {
  const all = [];
  const spec04 = path.join(root, 'specs/04-donation-and-payments.md');
  const fundsFile = path.join(root, 'content/funds.json');
  const funds = existsSync(fundsFile) ? JSON.parse(readFileSync(fundsFile, 'utf8')).funds : null;
  for (const file of documents(root)) {
    const text = readFileSync(file, 'utf8');
    const rel = path.relative(root, file);
    const counts = funds ? fundCountProblems(text, funds.length, rel) : [];
    for (const p of [...missingPaths(text, root), ...missingTreeEntries(text, root), ...retiredFacts(text, rel), ...counts]) all.push({ file: rel, ...p });
  }
  if (existsSync(spec04) && funds) {
    for (const p of fundTableMismatch(readFileSync(spec04, 'utf8'), funds)) all.push({ file: 'specs/04-donation-and-payments.md', ...p });
  }
  const spec11 = path.join(root, 'specs/11-plan-and-tasks.md');
  if (existsSync(spec11)) for (const p of taskStatusProblems(readFileSync(spec11, 'utf8'))) all.push({ file: 'specs/11-plan-and-tasks.md', ...p });
  return all;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = lint();
  if (problems.length) {
    for (const p of problems) console.error(`${p.file}:${p.line} ${p.message}`);
    console.error(`\nSpec lint: ${problems.length} problem(s). Update the document (or mark the line "planned"/[TBD]).`);
    process.exit(1);
  }
  console.log('Spec lint passed.');
}
