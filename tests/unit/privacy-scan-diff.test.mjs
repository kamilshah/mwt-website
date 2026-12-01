import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scanDiff } from '../../scripts/privacy-scan-diff.mjs';
import { SAMPLE_OTHER_EMAIL, SAMPLE_POSTCODE, SAMPLE_STREET_ADDRESS } from '../helpers/privacy-samples.mjs';

const diff = [
  'diff --git a/app/page.tsx b/app/page.tsx',
  '--- a/app/page.tsx',
  '+++ b/app/page.tsx',
  `+const a = '${SAMPLE_POSTCODE}';`,
  `-const removed = '${SAMPLE_POSTCODE}';`,
  `+<p>${SAMPLE_STREET_ADDRESS}</p>`,
  ' context line',
  'diff --git a/.github/workflows/x.yml b/.github/workflows/x.yml',
  '--- a/.github/workflows/x.yml',
  '+++ b/.github/workflows/x.yml',
  `+  contact: ${SAMPLE_OTHER_EMAIL}`,
].join('\n');

describe('privacy-scan-diff', () => {
  it('reports files and counts for added lines only, using the shared rules', () => {
    const r = scanDiff(diff);
    assert.deepEqual(r.files.postcode, ['app/page.tsx']);
    assert.deepEqual(r.files['street-address'], ['app/page.tsx']);
    assert.deepEqual(r.files.email, ['.github/workflows/x.yml']);
    assert.deepEqual(r.counts, { postcode: 1, 'street-address': 1, email: 1 });
  });

  it('can skip paths and never returns the matching text', () => {
    const r = scanDiff(diff, { skip: /^\.github\// });
    assert.equal(r.counts.email, 0);
    assert.ok(!JSON.stringify(r).includes(SAMPLE_POSTCODE));
  });
});
