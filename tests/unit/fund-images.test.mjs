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
});
