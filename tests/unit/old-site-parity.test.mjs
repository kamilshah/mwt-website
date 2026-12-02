// Launch gate 5.1 (specs/11): every page, section, form and plugin of the WordPress site is on the new site,
// replaced on purpose, deliberately retired with a reason, or tracked as pending with its task.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import audit from '../fixtures/old-site-features.json' with { type: 'json' };
import funds from '../../content/funds.json' with { type: 'json' };

const STATUSES = new Set(['present', 'changed', 'retired', 'pending']);

/** True if the new site serves this path. */
function served(path) {
  if (path === '/') return existsSync('app/page.tsx');
  if (path === '/sitemap.xml') return existsSync('app/sitemap.ts');
  const m = /^\/product\/([a-z0-9-]+)\/$/.exec(path);
  if (m) return funds.funds.some((f) => f.slug === m[1]);
  const seg = /^\/([a-z0-9-]+)\/$/.exec(path)?.[1];
  if (!seg) return false;
  if (existsSync(`app/${seg}/page.tsx`)) return true;
  const md = `content/pages/${seg}.md`;
  return existsSync(md) && !/^published:\s*false\s*$/m.test(readFileSync(md, 'utf8'));
}

describe('old site parity (launch gate 5.1)', () => {
  it('records when and from where the audit was taken', () => {
    assert.match(audit.taken, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(audit.sources.length > 0);
    assert.equal(new Set(audit.features.map((f) => f.id)).size, audit.features.length, 'ids are unique');
  });

  it('gives every old feature a status, and a reason or task where it is not simply present', () => {
    for (const f of audit.features) {
      assert.ok(STATUSES.has(f.status), `${f.id}: status`);
      if (f.status === 'retired' || f.status === 'changed') assert.ok(f.note && f.note.length > 10, `${f.id}: say why`);
      if (f.status === 'pending') assert.ok(f.task, `${f.id}: name the task that finishes it`);
    }
  });

  it('points every present or changed feature at a page the new site really serves', () => {
    for (const f of audit.features.filter((x) => x.new)) assert.ok(served(f.new), `${f.id}: ${f.new} is not served`);
  });
});
