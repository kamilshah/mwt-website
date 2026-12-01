import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { scanLine } from '../scripts/lib/privacy-patterns.mjs';
import { scanPaths } from '../scripts/privacy-scan.mjs';

describe('privacy scan (T-PRIV-001..003)', () => {
  it('T-PRIV-001 flags a UK postcode', () => {
    assert.deepEqual(scanLine("const code = 'SW1A 1AA';"), ['postcode']);
  });

  it('T-PRIV-002 flags a numbered street address but not ordinary words', () => {
    assert.deepEqual(scanLine('Visit us at 12 High Street'), ['street-address']);
    assert.deepEqual(scanLine('Upload the preview to Google Drive'), []);
    assert.deepEqual(scanLine('Close the dialog the usual way'), []);
  });

  it('T-PRIV-003 flags non-approved emails and allows the public address', () => {
    assert.deepEqual(scanLine('Email info@mercywelfaretrust.com'), []);
    assert.deepEqual(scanLine('Email someone@example.com'), ['email']);
    assert.deepEqual(scanLine('Email info@mercywelfaretrust.org'), ['email']);
  });

  it('ignores the charity number and action references', () => {
    assert.deepEqual(scanLine("const n = '1147907'; uses: actions/checkout@v6"), []);
  });

  it('reports file and line, never the matched text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mwt-priv-'));
    try {
      writeFileSync(join(dir, 'page.tsx'), 'ok line\nSW1A 1AA\n');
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
