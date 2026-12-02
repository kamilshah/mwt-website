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
      for (const text of [v.title, v.caption, ...(v.transcript ?? []).map((l) => l.text)]) assert.ok(!/consent/i.test(text), v.id);
      if (v.fund !== null) assert.ok(slugs.has(v.fund), `${v.id}: unknown fund ${v.fund}`);
      assert.ok(v.transcript === null || Array.isArray(v.transcript), `${v.id}: transcript is null (to be confirmed) or timed lines`);
    }
  });

  it('have a timed transcript in order, within the video, with captions carrying the same words (WCAG 1.2.1, 1.2.2)', () => {
    for (const v of data.videos.filter((x) => x.transcript)) {
      let last = -1;
      for (const line of v.transcript) {
        assert.ok(['en', 'ur', 'note'].includes(line.lang), `${v.id}: lang`);
        assert.ok(line.start >= last && line.end > line.start && line.end <= v.durationSeconds, `${v.id}: ${line.start}s is in order`);
        assert.ok(line.text.trim().length > 0, `${v.id}: empty line`);
        last = line.start;
      }
      assert.ok(v.transcriptSource && v.transcriptSource.length > 10, `${v.id}: say who transcribed and translated it`);
      assert.match(v.captions, /^\/videos\/[a-z0-9-]+\.en\.vtt$/, v.id);
      const vtt = readFileSync(`public${v.captions}`, 'utf8');
      assert.ok(vtt.startsWith('WEBVTT'), `${v.captions}: WebVTT header`);
      for (const line of v.transcript) assert.ok(vtt.includes(line.text), `${v.captions} is missing: ${line.text}`);
      assert.equal((vtt.match(/-->/g) ?? []).length, v.transcript.length, `${v.captions}: one cue per transcript line`);
    }
  });
});
