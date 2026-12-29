import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import data from '../../content/funds.json' with { type: 'json' };

const CANONICAL = [
  'Ahlul Bayt Fund',
  'Education Fund',
  'Fidyah',
  'General Donation',
  'Housing Project',
  'Interest Money',
  'Kaffarah',
  'Lillah',
  'Madinah Project',
  'Orphans / Needy Children Fund',
  'Ramadan 2027',
  'Sadaqah',
  'Zakat',
];

const funds = data.funds;
const bySlug = (slug) => funds.find((f) => f.slug === slug);

describe('canonical fund catalogue (specs/04 §2)', () => {
  it('has exactly the 13 canonical funds, in order', () => {
    assert.deepEqual(funds.map((f) => f.name), CANONICAL);
  });

  it('has unique, URL-safe slugs and no Qurbani or Ramadan 2026 entries', () => {
    const slugs = funds.map((f) => f.slug);
    assert.equal(new Set(slugs).size, slugs.length, 'slugs are unique');
    for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    const text = JSON.stringify(funds).toLowerCase();
    assert.ok(!text.includes('qurbani'));
    assert.ok(!funds.some((f) => f.name.includes('2026')));
    assert.deepEqual(bySlug('ramadan-2027').legacySlugs, ['ramadan-2026']);
  });

  it('prices Fidyah at £7 per day (£210 for 30 days)', () => {
    const fidya = bySlug('fidya');
    assert.equal(fidya.dailyRateGbp, 7);
    assert.equal(fidya.amountRule, '£7 per day (£210 for 30 days)');
    assert.deepEqual(fidya.legacySlugs, ['fidya-6-day']);
  });

  it('prices Kaffarah at £7 per day, by the number of days, as Fidyah is (T-080, #130)', () => {
    const kaffarah = bySlug('kaffarah');
    assert.equal(kaffarah.dailyRateGbp, 7);
    assert.equal(kaffarah.suggestedDays, undefined, 'the donor starts with an empty box');
    assert.equal(bySlug('fidya').suggestedDays, 30);
    assert.equal(kaffarah.amountRule, '£7 per day');
    assert.deepEqual(funds.filter((f) => f.dailyRateGbp).map((f) => f.slug), ['fidya', 'kaffarah'], 'and no other fund has a daily rate');
  });

  it('records the silver nisab as 612.36g with a dated £ value and a refresh note', () => {
    const { nisab } = bySlug('zakat');
    assert.equal(nisab.silverGrams, 612.36);
    // The £ value and date are refreshed monthly (T-050, scripts/update-nisab.mjs): check their shape, not a fixed figure.
    assert.match(nisab.asOf, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(nisab.asOf >= '2026-11-30' && nisab.asOf <= new Date().toISOString().slice(0, 10), 'asOf is a real, past date');
    assert.ok(nisab.silverGbpPerGram >= 0.3 && nisab.silverGbpPerGram <= 10);
    assert.equal(Math.round(nisab.silverGrams * nisab.silverGbpPerGram * 100) / 100, nisab.approxGbp);
    assert.match(nisab.note, /silver price/i);
    assert.ok(!JSON.stringify(nisab).includes('379.66'), 'March 2022 figure must not be used');
  });

  // Donations are recorded with these codes, so a code never moves to another fund (specs/04 §2; owner for the Treasurer, 2026-12-28).
  const APPROVED_CODES = {
    F01: 'ahlul-bayth-fund',
    F02: 'education-fund',
    F03: 'fidya',
    F04: 'general-donation',
    F05: 'housing-project',
    F06: 'interest-money',
    F07: 'kaffarah',
    F08: 'lillah',
    F09: 'madinah-project',
    F10: 'orphans-needy-children-fund',
    F11: 'ramadan-2027',
    F12: 'sadaqah',
    F13: 'zakat',
  };
  // When a fund is removed, its code is added here so that it is never given to another fund.
  const RETIRED_CODES = [];

  /** Every problem with the catalogue's codes, in words that say what to do. */
  function codeProblems(list, retired = RETIRED_CODES) {
    const problems = [];
    const codes = [...list.map((f) => f.code), ...retired];
    const expected = codes.map((_, i) => `F${String(i + 1).padStart(2, '0')}`);
    for (const f of list) {
      if (retired.includes(f.code)) problems.push(`${f.slug}: ${f.code} belonged to a fund that was removed`);
      else if (codes.filter((c) => c === f.code).length > 1) problems.push(`${f.slug}: ${f.code} is used twice`);
      else if (!expected.includes(f.code)) problems.push(`${f.slug}: has ${f.code}, but the next number is ${expected.find((c) => !codes.includes(c))}`);
    }
    for (const f of list) if (APPROVED_CODES[f.code] && APPROVED_CODES[f.code] !== f.slug) problems.push(`${f.slug}: ${f.code} belongs to ${APPROVED_CODES[f.code]}`);
    return problems;
  }

  it('gives every fund its approved code', () => {
    assert.deepEqual(codeProblems(funds), []);
    for (const [code, slug] of Object.entries(APPROVED_CODES)) if (!RETIRED_CODES.includes(code)) assert.equal(bySlug(slug)?.code, code, slug);
  });

  it('a new fund must take the next number: missing, skipped, repeated, moved and retired codes are refused', () => {
    const next = `F${String(funds.length + RETIRED_CODES.length + 1).padStart(2, '0')}`;
    const withNew = (code) => [...funds, { slug: 'new-fund', code }];
    assert.deepEqual(codeProblems(withNew(next)), []);
    assert.deepEqual(codeProblems([{ slug: 'new-fund', code: next }, ...funds]), [], 'its place in the list doesn’t matter');
    for (const bad of [null, undefined, '', 'F99', 'F1', 'new']) assert.deepEqual(codeProblems(withNew(bad)), [`new-fund: has ${bad}, but the next number is ${next}`]);
    assert.ok(codeProblems(withNew('F13')).includes('new-fund: F13 is used twice'));
    const withoutZakat = funds.filter((f) => f.slug !== 'zakat');
    assert.ok(codeProblems([...withoutZakat, { slug: 'new-fund', code: 'F13' }]).includes('new-fund: F13 belongs to zakat'));
    assert.deepEqual(codeProblems([...withoutZakat, { slug: 'new-fund', code: next }], ['F13']), []);
    assert.ok(codeProblems([...withoutZakat, { slug: 'new-fund', code: 'F13' }], ['F13']).some((p) => p.includes('was removed')));
  });

  it('only states Zakat eligibility where the specs confirm it', () => {
    const confirmed = Object.fromEntries(funds.filter((f) => f.zakatEligible !== null).map((f) => [f.slug, f.zakatEligible]));
    // Treasurer, 2026-12-02 (specs/04 §2).
    assert.deepEqual(confirmed, {
      'ahlul-bayth-fund': false,
      'education-fund': false,
      'general-donation': true,
      'interest-money': false,
      lillah: false,
      'madinah-project': true,
      'orphans-needy-children-fund': true,
      'ramadan-2027': true,
      zakat: true,
    });
  });
});
