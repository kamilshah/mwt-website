import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { scanLine } from '../../scripts/lib/privacy-patterns.mjs';
import { scanPaths } from '../../scripts/privacy-scan.mjs';
import { SAMPLE_LOOKALIKE_EMAIL, SAMPLE_OTHER_EMAIL, SAMPLE_POSTCODE, SAMPLE_STREET_ADDRESS } from '../helpers/privacy-samples.mjs';

describe('privacy scan (T-PRIV-001..003)', () => {
  it('T-PRIV-001 flags a UK postcode', () => {
    assert.deepEqual(scanLine(`const code = '${SAMPLE_POSTCODE}';`), ['postcode']);
  });

  it('T-PRIV-002 flags a numbered street address but not ordinary words', () => {
    assert.deepEqual(scanLine(`Visit us at ${SAMPLE_STREET_ADDRESS}`), ['street-address']);
    assert.deepEqual(scanLine('Upload the preview to Google Drive'), []);
    assert.deepEqual(scanLine('Close the dialog the usual way'), []);
  });

  it('T-PRIV-003 flags non-approved emails and allows the public address', () => {
    assert.deepEqual(scanLine('Email info@mercywelfaretrust.com'), []);
    assert.deepEqual(scanLine(`Email ${SAMPLE_OTHER_EMAIL}`), ['email']);
    assert.deepEqual(scanLine(`Email ${SAMPLE_LOOKALIKE_EMAIL}`), ['email']);
  });

  it('ignores the charity number and action references', () => {
    assert.deepEqual(scanLine("const n = '1147907'; uses: actions/checkout@v6"), []);
  });

  it('reports file and line, never the matched text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mwt-priv-'));
    try {
      writeFileSync(join(dir, 'page.tsx'), `ok line\n${SAMPLE_POSTCODE}\n`);
      const results = scanPaths([dir]);
      assert.equal(results.length, 1);
      assert.equal(results[0].line, 2);
      assert.equal(results[0].kind, 'postcode');
      assert.ok(!('text' in results[0]));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
