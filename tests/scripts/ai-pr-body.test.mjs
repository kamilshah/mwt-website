import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

const SCRIPT_PATH = resolve(process.cwd(), 'scripts/ai-pr-body.mjs');

describe('ai-pr-body.mjs privacy and output guardrails', () => {
  it('generates fallback PR body with info@mercywelfaretrust.com and mercywelfaretrust.com and zero UK postcodes/street addresses', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'mwt-pr-body-'));
    const outFile = join(tempDir, 'pr-body.md');

    try {
      execFileSync(process.execPath, [SCRIPT_PATH, '--out', outFile, '--title', 'Test PR'], {
        env: {
          ...process.env,
          OPENAI_API_KEY: '',
          GEMINI_API_KEY: '',
          PR_BODY_PATH: outFile,
          PR_TITLE: 'Test PR',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const body = readFileSync(outFile, 'utf8');
      assert.match(body, /info@mercywelfaretrust\.com/);
      assert.match(body, /mercywelfaretrust\.com/);
      assert.doesNotMatch(body, /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i);
      assert.doesNotMatch(
        body,
        /\b\d+\s+[A-Za-z0-9'-]+\s+(street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|cl|way|court|ct|place|pl|terrace|ter|hill|gardens|gdns)\b/i
      );
      assert.doesNotMatch(body, /!\[[^\]]*\]\([^)]*\)/);
      assert.doesNotMatch(body, /<\/?[a-zA-Z][^>]*>/);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
