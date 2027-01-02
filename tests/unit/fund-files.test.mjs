// T-037: one file per fund. Editors change text and photos in content/funds/<slug>.md (website editor);
// fund codes, Zakat eligibility, amounts, rates and the nisab stay in content/funds.json, changed only through a
// pull request the Treasurer reviews (owner decision, 2026-12-02; specs/06 §4).
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import data from '../../content/funds.json' with { type: 'json' };
import { fundFile, fundFrontMatter, matter, needsMatter } from '../helpers/funds.mjs';

const EDITOR_FIELDS = ['summary', 'image', 'gallery', 'source'];
const TREASURER_FIELDS = ['name', 'slug', 'legacySlugs', 'code', 'zakatEligible', 'amountRule', 'dailyRateGbp', 'suggestedDays', 'availability', 'nisab'];

/** The website editor's config, parsed with the same YAML reader the site uses for front matter. */
const cms = matter ? matter(`---\n${readFileSync('public/admin/config.yml', 'utf8')}\n---\n`).data : {};
const fieldNames = (fields) => fields.flatMap((f) => [f.name, ...(f.fields ? fieldNames(f.fields) : [])]);

describe('one file per fund', needsMatter, () => {
  it('every fund has exactly one content file, and every content file is a fund', () => {
    const slugs = data.funds.map((f) => f.slug).sort();
    const files = readdirSync('content/funds').filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')).sort();
    assert.deepEqual(files, slugs);
    for (const slug of slugs) assert.ok(existsSync(fundFile(slug)), slug);
  });

  it('content files hold only text and photos (no codes, Zakat eligibility, amounts or rates)', () => {
    for (const f of data.funds) {
      const keys = Object.keys(fundFrontMatter(f.slug));
      for (const k of keys) assert.ok(EDITOR_FIELDS.includes(k), `${fundFile(f.slug)}: "${k}" belongs in content/funds.json`);
    }
  });

  it('content/funds.json holds only the Treasurer-owned data', () => {
    for (const f of data.funds) {
      for (const k of Object.keys(f)) assert.ok(TREASURER_FIELDS.includes(k), `content/funds.json ${f.slug}: "${k}" belongs in ${fundFile(f.slug)}`);
    }
  });

  it('any daily rate in a fund’s editable text matches the Treasurer’s rate in content/funds.json', () => {
    for (const f of data.funds) {
      const text = `${fundFrontMatter(f.slug).summary ?? ''}\n${matter(readFileSync(fundFile(f.slug), 'utf8')).content}`;
      for (const m of text.matchAll(/£(\d+(?:\.\d+)?) per day/g)) {
        assert.equal(Number(m[1]), f.dailyRateGbp ?? Number(f.amountRule?.match(/£(\d+(?:\.\d+)?) per day/)?.[1]), `${fundFile(f.slug)}: "${m[0]}"`);
      }
    }
  });

  it('the website editor can change fund text and photos but not codes, eligibility, amounts or rates', () => {
    const funds = cms.collections.find((c) => c.name === 'funds');
    assert.equal(funds.folder, 'content/funds');
    assert.equal(funds.create, false, 'funds are added by the Treasurer, not in the editor');
    assert.equal(funds.delete, false);
    const names = fieldNames(funds.fields);
    for (const k of ['summary', 'image', 'gallery', 'body']) assert.ok(names.includes(k), k);
    for (const k of TREASURER_FIELDS.filter((k) => k !== 'name')) assert.ok(!names.includes(k), `editor must not edit "${k}"`);
    for (const k of names.filter((n) => !['src', 'alt', 'caption', 'section', 'focus', 'published', 'showsPeople', 'consentRef', 'body'].includes(n))) {
      assert.ok(EDITOR_FIELDS.includes(k), `unexpected editor field "${k}"`);
    }
  });

  it('the website editor has a Home and About section for the banner photos', () => {
    const site = cms.collections.find((c) => c.name === 'site');
    const file = site.files.find((f) => f.file === 'content/site-photos.json');
    assert.ok(file);
    const names = file.fields.map((f) => f.name);
    for (const k of ['homeHero', 'about']) assert.ok(names.includes(k), k);
    for (const k of ['homeHero', 'about']) {
      const photo = file.fields.find((f) => f.name === k);
      assert.deepEqual(fieldNames(photo.fields).sort(), ['alt', 'consentRef', 'focus', 'showsPeople', 'source', 'src']);
    }
  });
});
