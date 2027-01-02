// T-135: past projects (specs/02 §5d) show completed work with a recorded source and no previous branding.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync } from 'node:fs';
import data from '../../content/past-projects.json' with { type: 'json' };

describe('past projects (T-135)', () => {
  it('has unique ids and every field filled in, including the source', () => {
    assert.ok(data.projects.length > 0);
    assert.equal(new Set(data.projects.map((p) => p.id)).size, data.projects.length);
    for (const p of data.projects)
      for (const key of ['id', 'title', 'place', 'years', 'text', 'source']) assert.ok(p[key]?.trim(), `${p.id}: ${key}`);
  });

  it('gives every project either a picture file that exists, with alt text, caption and source, or an illustration', () => {
    for (const p of data.projects) {
      assert.ok(Boolean(p.image) !== Boolean(p.illustration), p.id);
      if (!p.image) continue;
      assert.ok(existsSync(`public${p.image.src}`), p.image.src);
      for (const key of ['alt', 'caption', 'source']) assert.ok(p.image[key]?.trim(), `${p.id}: ${key}`);
      if (p.image.showsPeople) assert.ok(p.image.consentRef, `${p.id}: consent reference`);
    }
    const pictures = data.projects.flatMap((p) => (p.image ? [p.image.src] : []));
    assert.equal(new Set(pictures).size, pictures.length, 'no picture twice');
  });

  it('never shows the previous name, bank details or a web address', () => {
    for (const { title, place, years, text, image } of data.projects)
      assert.doesNotMatch([title, place, years, text, image?.alt, image?.caption].join(' '), /ihsan|\bIGR\b|https?:|sort code|\d{2}-\d{2}-\d{2}/i);
  });
});
