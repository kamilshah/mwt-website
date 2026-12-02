// T-034: every secret and variable the workflows use, and every setting the Pages Functions read, is listed
// in specs/09-editorial-and-delivery.md §7, so nobody has to guess what a secret is for or whether it is
// still needed. Values are never in the repository.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const spec = readFileSync('specs/09-editorial-and-delivery.md', 'utf8');
const section = spec.slice(spec.indexOf('## 7. Access and secrets management'), spec.indexOf('## 8.'));
const documented = new Set([...section.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1]));

function namesIn(dir, re, ext) {
  const out = new Map();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(ext))) {
    for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(re)) out.set(m[1], [...(out.get(m[1]) ?? []), f]);
  }
  return out;
}

describe('secrets and settings inventory (T-034)', () => {
  it('finds the §7 section', () => {
    assert.ok(section.includes('GitHub secrets and variables'), 'inventory heading in spec 09 §7');
  });

  it('documents every GitHub secret and variable a workflow uses', () => {
    const used = new Map([...namesIn('.github/workflows', /\bsecrets\.([A-Z][A-Z0-9_]+)/g, '.yml'), ...namesIn('.github/workflows', /\bvars\.([A-Z][A-Z0-9_]+)/g, '.yml')]);
    const missing = [...used].filter(([name]) => !documented.has(name)).map(([name, files]) => `${name} (${[...new Set(files)].join(', ')})`);
    assert.deepEqual(missing, [], 'add these to the table in specs/09 §7');
  });

  it('documents every Cloudflare setting a Pages Function reads', () => {
    const names = new Set();
    for (const dir of ['functions/api', 'lib/contact', 'lib/giftaid']) for (const name of namesIn(dir, /\benv\.([A-Z][A-Z0-9_]+)/g, '.ts').keys()) names.add(name);
    assert.ok(names.has('GMAIL_REFRESH_TOKEN'), 'reads the shared helpers too');
    const missing = [...names].filter((name) => !documented.has(name));
    assert.deepEqual(missing, [], 'add these to the Cloudflare table in specs/09 §7');
  });
});
