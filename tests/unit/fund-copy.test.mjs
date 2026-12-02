// Fund descriptions (content/funds/<slug>.md): migrated verbatim from the previous website (edits only with the
// owner's dated approval) or written for the new site and approved, with the source recorded.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { matter, needsMatter } from '../helpers/funds.mjs';
import data from '../../content/funds.json' with { type: 'json' };

const slugs = new Set(data.funds.map((f) => f.slug));
const files = readdirSync('content/funds').filter((f) => f.endsWith('.md'));

describe('fund descriptions', needsMatter, () => {
  it('belong to a catalogue fund, and every description records its source', () => {
    assert.ok(files.length > 0);
    for (const file of files) {
      const { data: fm, content } = matter(readFileSync(`content/funds/${file}`, 'utf8'));
      assert.ok(slugs.has(file.replace(/\.md$/, '')), file);
      if (!content.trim()) continue; // summary and photos only, no description
      assert.match(
        fm.source ?? '',
        /^(mercywelfaretrust\.com\/product\/[a-z0-9-]+ \(previous website\), wording copied verbatim(; edited with the owner’s approval \(\d{4}-\d{2}-\d{2}\))?|written for the new site; approved by the owner \(\d{4}-\d{2}-\d{2}\))$/,
        file,
      );
    }
  });

  it('contain no HTML, no outdated figures and no named beneficiaries', () => {
    for (const file of files) {
      const body = matter(readFileSync(`content/funds/${file}`, 'utf8')).content;
      assert.ok(!/<\/?[a-z][^>]*>/i.test(body), `${file}: HTML`);
      assert.ok(!/\b2026\b|£379\.66|£6\b|£180/.test(body), `${file}: outdated figure`);
      assert.ok(!/\bSyed [A-Z][a-z]+ Hussain\b/.test(body), `${file}: named beneficiary`);
    }
  });
});
