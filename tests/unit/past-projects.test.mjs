// T-135: past projects (specs/02 §5d) show completed work with a recorded source and no previous branding.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import data from '../../content/past-projects.json' with { type: 'json' };

describe('past projects (T-135)', () => {
  it('has unique ids and every field filled in, including the source', () => {
    assert.ok(data.projects.length > 0);
    assert.equal(new Set(data.projects.map((p) => p.id)).size, data.projects.length);
    for (const p of data.projects)
      for (const key of ['id', 'title', 'place', 'years', 'text', 'source']) assert.ok(p[key]?.trim(), `${p.id}: ${key}`);
  });

  it('never shows the previous name, bank details or a web address', () => {
    for (const { title, place, years, text } of data.projects)
      assert.doesNotMatch([title, place, years, text].join(' '), /ihsan|\bIGR\b|https?:|sort code|\d{2}-\d{2}-\d{2}/i);
  });
});
