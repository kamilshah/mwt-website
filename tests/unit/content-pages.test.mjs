// Editor-managed pages (content/pages/*.md): validation rules and the repository's pages.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RESERVED_SLUGS, validatePage } from '../../lib/content/validatePage.ts';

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

describe('content/pages in the repository', () => {
  it('all pass the content check', async () => {
    let checkContent;
    try {
      ({ checkContent } = await import('../../scripts/check-content.mjs'));
    } catch {
      return; // gray-matter not installed (Unit Tests workflow); `npm run check` runs this
    }
    assert.deepEqual(checkContent(), []);
  });
});
