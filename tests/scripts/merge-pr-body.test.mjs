import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { END, mergePrBody, START } from '../../scripts/merge-pr-body.mjs';

describe('merge-pr-body', () => {
  it('uses only the AI block when the body is empty', () => {
    assert.equal(mergePrBody('', 'AI text'), `${START}\nAI text\n${END}\n`);
  });

  it('keeps the human-written body and appends the AI block', () => {
    const out = mergePrBody('## Summary\nHuman notes\n- [x] Treasurer approved', 'AI text');
    assert.ok(out.startsWith('## Summary\nHuman notes\n- [x] Treasurer approved'));
    assert.ok(out.includes(`${START}\nAI text\n${END}`));
  });

  it('replaces only the previous AI block on later pushes', () => {
    const first = mergePrBody('Human notes', 'old AI');
    const second = mergePrBody(`${first}\nMore human notes`, 'new AI');
    assert.ok(second.includes('Human notes'));
    assert.ok(second.includes('More human notes'));
    assert.ok(second.includes('new AI'));
    assert.ok(!second.includes('old AI'));
    assert.equal(second.split(START).length, 2);
  });
});
