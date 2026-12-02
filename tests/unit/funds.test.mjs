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

  it('never invents fund codes: every code is null until the Treasurer sets it', () => {
    for (const f of funds) assert.equal(f.code, null, `${f.name} code must stay [TBD]`);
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
