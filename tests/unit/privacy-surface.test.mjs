// Zero UK postcodes, numbered street addresses or extra email addresses across source,
// content, specs and test fixtures (the build output is scanned in CI and in E2E).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scanPaths } from '../../scripts/privacy-scan.mjs';

describe('privacy surface', () => {
  it('finds no postcode, street address or non-approved email in the repository', () => {
    const findings = scanPaths(['app', 'components', 'content', 'functions', 'integrations', 'lib', 'public', 'specs', 'tests']);
    assert.deepEqual(findings, []);
  });
});
