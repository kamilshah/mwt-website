// Fund photos (content/funds.json "image"): real files, descriptive alt text, documented source.
// Photos of identifiable people are not used without a consent reference (constitution R6).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { describe, it } from 'node:test';
import data from '../../content/funds.json' with { type: 'json' };

describe('fund photos', () => {
  const withImages = data.funds.filter((f) => f.image);

  it('point at existing lowercase-hyphen files under /images/projects/', () => {
    assert.ok(withImages.length > 0);
    for (const f of withImages) {
      assert.match(f.image.src, /^\/images\/projects\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/, f.slug);
      assert.ok(existsSync(`public${f.image.src}`), f.image.src);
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
      assert.match(g.src, /^\/images\/projects\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/, g.slug);
      assert.ok(existsSync(`public${g.src}`), g.src);
      assert.ok(g.alt.length >= 10 && g.alt.length <= 150 && !/^(image|photo|picture)\b/i.test(g.alt), g.src);
      assert.ok(g.caption.length >= 10 && g.caption.length <= 120, g.src);
      if (g.showsPeople) assert.ok(g.consentRef && g.consentRef.length > 10, `${g.src}: photos of people need a consent reference (constitution R6)`);
      else assert.match(g.source, /blurred|no people/i, `${g.src}: say how identifying details were handled`);
      assert.ok(!/consent/i.test(g.caption), 'the consent reference is never shown on the site');
    }
  });
});

