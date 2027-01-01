// Editor-managed pages (content/pages/*.md): validation rules and the repository's pages.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { RESERVED_SLUGS, validatePage } from '../../lib/content/validatePage.ts';
import funds from '../../content/funds.json' with { type: 'json' };
import { formatAsOf } from '../../scripts/update-nisab.mjs';

const GOOD = {
  title: 'Our water projects',
  description: 'How Mercy Welfare Trust supports access to clean water through grassroots partners and local volunteers.',
  published: true,
};
const BODY = 'This page explains our approach to clean water projects with local partners in some detail.';

describe('validatePage', () => {
  it('accepts a valid page', () => {
    assert.deepEqual(validatePage('our-water-projects', GOOD, BODY), []);
  });

  it('rejects bad or reserved page names', () => {
    assert.match(validatePage('Our Page', GOOD, BODY).join(), /lowercase/);
    for (const slug of ['donate', 'about-us', 'admin', 'product']) {
      assert.ok(RESERVED_SLUGS.has(slug));
      assert.match(validatePage(slug, GOOD, BODY).join(), /already used/);
    }
  });

  it('checks title, summary and text length', () => {
    const errors = validatePage('x-page', { title: 'Hi', description: 'Too short' }, 'short').join('\n');
    assert.match(errors, /Title must be between 3 and 60/);
    assert.match(errors, /Summary .* between 50 and 160/);
    assert.match(errors, /at least 50 characters/);
  });

  it('blocks raw HTML and inline images in the page text', () => {
    assert.match(validatePage('a-page', GOOD, `${BODY} <script>alert(1)</script>`).join(), /cannot contain HTML/);
    assert.match(validatePage('a-page', GOOD, `${BODY} ![x](/images/a.jpg)`).join(), /Images inside the page text/);
  });

  it('requires a real file, descriptive alt text, and a consent reference for photos of people', () => {
    const hero = { image: '/images/uploads/water-well-1.jpg', alt: 'Children collecting water at a new well', shows_people: true };
    assert.match(validatePage('a-page', { ...GOOD, hero }, BODY, () => true).join(), /consent reference/);
    assert.deepEqual(validatePage('a-page', { ...GOOD, hero: { ...hero, consent_ref: 'CR-0001' } }, BODY, () => true), []);
    assert.match(validatePage('a-page', { ...GOOD, hero: { ...hero, consent_ref: 'CR-1' } }, BODY, () => false).join(), /was not found/);
    assert.match(validatePage('a-page', { ...GOOD, hero: { ...hero, consent_ref: 'CR-1', alt: 'image' } }, BODY).join(), /add alt text|describe what/);
    assert.match(validatePage('a-page', { ...GOOD, hero: { image: '/images/My Photo.JPG', alt: 'A clear description' } }, BODY).join(), /lowercase-hyphen/);
  });
});

describe('pages that name real people (constitution R6)', () => {
  const PEOPLE = { ...GOOD, names_real_people: true };
  it('needs a consent reference before it can be published', () => {
    assert.match(validatePage('a-page', PEOPLE, BODY).join(), /consent reference before publishing/);
    assert.match(validatePage('a-page', { ...PEOPLE, consent_ref: '  ' }, BODY).join(), /consent reference/);
    assert.deepEqual(validatePage('a-page', { ...PEOPLE, consent_ref: 'CR-0001' }, BODY), []);
  });
  it('can be kept as a draft without one', () => {
    assert.deepEqual(validatePage('a-page', { ...PEOPLE, published: false }, BODY), []);
  });
  it('rejects a non yes/no value', () => {
    assert.match(validatePage('a-page', { ...GOOD, names_real_people: 'yes' }, BODY).join(), /yes or no/);
  });
});

describe('giving guides migrated from the old site (specs/02)', () => {
  const read = (slug) => readFileSync(`content/pages/${slug}.md`, 'utf8');
  it('apply the approved corrections and never the old figures', () => {
    const zakat = read('zakat');
    assert.ok(zakat.includes('612.36 grams of silver'));
    const { nisab } = funds.funds.find((f) => f.slug === 'zakat');
    const sentence = `As of ${formatAsOf(nisab.asOf)}, the nisab based on the silver standard was approximately £${nisab.approxGbp.toFixed(2)}.`;
    assert.ok(zakat.includes(sentence), 'the Zakat guide shows the same dated nisab as content/funds.json');
    assert.ok(!zakat.includes('379.66') && !zakat.includes('March 2022'));
    const fidyah = read('fidiyah');
    assert.ok(fidyah.includes('£7 per day') && fidyah.includes('£7 x 30 days = £210'));
    assert.ok(!/£6\b|£180/.test(fidyah));
  });
  it('keep the Qur’an references from the old site', () => {
    assert.ok(read('zakat').includes('(Qur’an 9:103)'));
    assert.ok(read('kaffarah').includes('(Qur’an 2:160)'));
    assert.ok(read('lillah').includes('(Sahih Muslim)'));
  });
  it('keep the T-118 language corrections (Hadith spelling approved by the owner, 2026-12-31)', () => {
    const guides = ['ahlul-bayth-fund', 'fidiyah', 'lillah'].map(read).join('\n');
    assert.doesNotMatch(guides, /fulfill|nutritional meals|scholarship program |the prophet Muhammad|importance in respecting|ensure to reference|I advice/);
    assert.ok(guides.includes('“I advise you to be kind to my Ahlul-Bayt for verily'));
    const identified = 'have been identified in many developing countries, such as Pakistan, India and Algeria, and will be provided';
    assert.ok(guides.includes(identified));
    assert.ok(readFileSync('content/funds/ahlul-bayth-fund.md', 'utf8').includes(identified));
  });
  it('publish the Ahlul Bayt page (named beneficiaries) only with a consent reference (CEO, 2026-12-02)', () => {
    const page = read('ahlul-bayth-fund');
    assert.match(page, /^names_real_people: true$/m);
    assert.match(page, /^published: true$/m);
    assert.match(page, /^consent_ref: "Consent given via the CEO, April 2023/m);
  });
});

describe('content/pages in the repository', () => {
  it('all pass the content check', async () => {
    let checkContent;
    try {
      ({ checkContent } = await import('../../scripts/check-content.mjs'));
    } catch {
      return; // gray-matter not installed (a run without npm ci); `npm run check` runs this
    }
    assert.deepEqual(checkContent(), []);
  });
});
