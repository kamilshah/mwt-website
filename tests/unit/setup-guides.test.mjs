// T-077 (#124): setup guides must not tell anyone to put the charity's real Gmail credentials or Sheet webhooks
// where pull-request code runs (PR previews, `mwt-website-preview`, `mwt-website-test`), and must not ask for
// real personal details in tests. The rule itself is `docs/CLOUDFLARE-CREDENTIALS.md` §4.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const docs = path.join(process.cwd(), 'docs');
const guides = readdirSync(docs)
  .filter((f) => f.endsWith('-SETUP.md') || f === 'APPS-SCRIPT-DEPLOY.md')
  .map((f) => ({ file: f, text: readFileSync(path.join(docs, f), 'utf8') }));

// Settings that reach the charity's real mailbox or donor/query Sheets.
const PRODUCTION_SETTING = /\b(GMAIL_(CLIENT_ID|CLIENT_SECRET|REFRESH_TOKEN)|GIFTAID_SHEETS_WEBHOOK_(URL|SECRET)|SHEETS_WEBHOOK_(URL|SECRET))\b/;

// Wording that offers a preview as a place for real settings or real details.
const OFFERS_PREVIEW = [
  /\(Production,? and Preview/i,
  /Preview (only )?if you want to test/i,
  /on a preview with your own details/i,
  /with your own details/i,
];

describe('setup guides keep real credentials and real details out of previews (T-077)', () => {
  it('finds the guides it checks', () => {
    for (const name of ['GIFT-AID-SETUP.md', 'GMAIL-SETUP.md', 'QUERIES-SHEET-SETUP.md', 'APPS-SCRIPT-DEPLOY.md']) {
      assert.ok(guides.some((g) => g.file === name), name);
    }
  });

  it('never offers Preview for real settings, or asks for your own details in a test', () => {
    for (const { file, text } of guides) {
      for (const pattern of OFFERS_PREVIEW) assert.doesNotMatch(text, pattern, `${file}: ${pattern}`);
    }
  });

  it('cites the rule wherever a guide sets a real mailbox or Sheet setting', () => {
    for (const { file, text } of guides) {
      if (PRODUCTION_SETTING.test(text)) assert.match(text, /CLOUDFLARE-CREDENTIALS\.md` §4/, file);
    }
  });
});
