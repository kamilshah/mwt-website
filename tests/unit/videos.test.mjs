// Videos of our work (content/videos.json, specs/06): served from this site, metadata removed,
// consent recorded for people (never shown), and a transcript slot for accessibility.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import data from '../../content/videos.json' with { type: 'json' };
import funds from '../../content/funds.json' with { type: 'json' };

const MAX_BYTES = 10 * 1024 * 1024;

describe('videos', () => {
  it('point at small local MP4 files with a local poster image', () => {
    assert.ok(data.videos.length > 0);
    for (const v of data.videos) {
      assert.match(v.src, /^\/videos\/[a-z0-9-]+\.mp4$/, v.id);
      assert.ok(existsSync(`public${v.src}`), v.src);
      assert.ok(statSync(`public${v.src}`).size <= MAX_BYTES, `${v.src}: keep videos under 10 MB`);
      assert.match(v.poster, /^\/images\/projects\/[a-z0-9-]+\.jpg$/, v.id);
      assert.ok(existsSync(`public${v.poster}`), v.poster);
    }
  });

  it('carry no camera metadata (location, device, original date)', () => {
    for (const v of data.videos) {
      const bytes = readFileSync(`public${v.src}`).toString('latin1');
      for (const marker of ['com.apple.' + 'quick' + 'time', '\u00a9xyz', '\u00a9day', 'location']) {
        assert.ok(!bytes.includes(marker), `${v.src}: strip metadata (${JSON.stringify(marker)} found)`);
      }
    }
  });

  it('record consent for people, never show it, and link to a real fund', () => {
    const slugs = new Set(funds.funds.map((f) => f.slug));
    for (const v of data.videos) {
      if (v.showsPeople) assert.ok(v.consentRef && v.consentRef.length > 10, `${v.id}: consent reference (constitution R6)`);
      for (const text of [v.title, v.caption, v.transcript ?? '']) assert.ok(!/consent/i.test(text), v.id);
      if (v.fund !== null) assert.ok(slugs.has(v.fund), `${v.id}: unknown fund ${v.fund}`);
      assert.ok(v.transcript === null || v.transcript.length > 20, `${v.id}: transcript is null (to be confirmed) or real text`);
    }
  });
});
