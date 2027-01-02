// Fund photos ("image" and "gallery" in content/funds/<slug>.md): real files, descriptive alt text, documented source.
// Photos of identifiable people are not used without a consent reference (constitution R6).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import { FUNDS, needsMatter } from '../helpers/funds.mjs';

const data = { funds: FUNDS };
import sitePhotos from '../../content/site-photos.json' with { type: 'json' };
import voices from '../../content/testimonials.json' with { type: 'json' };

describe('fund photos', needsMatter, () => {
  const withImages = data.funds.filter((f) => f.image);

  it('point at existing lowercase-hyphen files under /images/projects/ or /images/uploads/ (website editor)', () => {
    assert.ok(withImages.length > 0);
    for (const f of withImages) {
      assert.match(f.image.src, /^\/images\/(projects|uploads)\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/, f.slug);
      assert.ok(existsSync(`public${f.image.src}`), f.image.src);
    }
  });

  it('main photos of people carry a consent reference, like gallery photos', () => {
    for (const f of withImages) if (f.image.showsPeople) assert.ok(f.image.consentRef && f.image.consentRef.length > 10, f.slug);
  });

  it('home and About banner photos are approved gallery photos with their consent reference', () => {
    const gallery = new Map(data.funds.flatMap((f) => (f.gallery ?? []).map((g) => [g.src, g])));
    for (const [key, photo] of Object.entries(sitePhotos).filter(([k]) => !k.startsWith('_'))) {
      assert.ok(gallery.has(photo.src), `${key}: must be a photo already approved for a fund gallery`);
      assert.ok(existsSync(`public${photo.src}`), photo.src);
      assert.equal(photo.consentRef, gallery.get(photo.src).consentRef, `${key}: same consent reference as the gallery photo`);
      assert.ok(photo.alt.length >= 10, key);
    }
  });

  it('testimonial photos are real files with alt text, a source and a consent reference that is never in the caption (T-131)', () => {
    assert.ok(voices.testimonials.length > 0);
    for (const { caption, photo } of voices.testimonials.filter((t) => t.photo)) {
      assert.match(photo.src, /^\/images\/(projects|uploads)\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/, caption);
      assert.ok(existsSync(`public${photo.src}`), photo.src);
      assert.ok(photo.alt.length >= 10 && photo.alt.length <= 150 && !/^(image|photo|picture)\b/i.test(photo.alt), caption);
      assert.ok(photo.source?.length > 10, caption);
      assert.equal(photo.showsPeople, true, caption);
      assert.ok(photo.consentRef?.length > 10, caption);
      assert.ok(!/consent|agreed/i.test(caption), caption);
    }
  });

  it('have descriptive alt text and a recorded source', () => {
    for (const f of withImages) {
      assert.ok(f.image.alt.length >= 10 && f.image.alt.length <= 150, f.slug);
      assert.ok(!/^(image|photo|picture)\b/i.test(f.image.alt), f.slug);
      assert.ok(f.image.source && f.image.source.length > 10, f.slug);
    }
  });

  it('gallery photos (photos of completed work) follow the same rules, with a caption', () => {
    const items = data.funds.flatMap((f) => (f.gallery ?? []).map((g) => ({ slug: f.slug, ...g })));
    assert.ok(items.length > 0);
    for (const g of items) {
      assert.match(g.src, /^\/images\/(projects|uploads)\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/, g.slug);
      assert.ok(existsSync(`public${g.src}`), g.src);
      assert.ok(g.alt.length >= 10 && g.alt.length <= 150 && !/^(image|photo|picture)\b/i.test(g.alt), g.src);
      assert.ok(g.caption.length >= 10 && g.caption.length <= 120, g.src);
      if (g.showsPeople) assert.ok(g.consentRef && g.consentRef.length > 10, `${g.src}: photos of people need a consent reference (constitution R6)`);
      else assert.match(g.source, /blurred|no people/i, `${g.src}: say how identifying details were handled`);
      assert.ok(!/consent/i.test(g.caption), 'the consent reference is never shown on the site');
      if (g.focus !== undefined) assert.match(g.focus, /^\d{1,3}% \d{1,3}%$/, `${g.src}: focus is "x% y%"`);
      if (g.published !== undefined) assert.equal(g.published, false, `${g.src}: only published: false is used`);
      assert.equal(g.landscape, undefined, `${g.src}: every photo uses the same 4:3 tile (no landscape flag)`);
    }
  });

  it('shows at most three photos per fund page, so photos never outweigh the text (specs/07)', () => {
    for (const f of data.funds) {
      const shown = (f.gallery ?? []).filter((g) => g.published !== false);
      assert.ok(shown.length <= 3, `${f.slug}: ${shown.length} published photos; set "published": false on the extras`);
    }
  });
});

