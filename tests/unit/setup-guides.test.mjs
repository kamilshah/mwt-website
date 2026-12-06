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

/** Where pull-request code runs: PR previews and the two non-production Pages projects. */
const PREVIEW = /\bpreviews?\b|mwt-website-preview|mwt-website-test/i;
/** A sentence that forbids rather than offers. "only" is not enough: "Preview only if you want to test" offers it. */
const FORBIDS = /\b(never|not|no|none)\b|n['’]t\b/i;

/**
 * Sentences that associate a real mailbox or Sheet setting with a preview: in any section (between "## " headings)
 * that names such a setting, every sentence mentioning a preview or test project must forbid it.
 */
export function previewOffers(markdown) {
  const offers = [];
  for (const section of markdown.split(/^## /m)) {
    if (!PRODUCTION_SETTING.test(section)) continue;
    for (const sentence of section.split(/(?<=[.:;])\s+|\n/)) {
      if (PREVIEW.test(sentence) && !FORBIDS.test(sentence)) offers.push(sentence.trim());
    }
  }
  return offers;
}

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

  it('never associates a real mailbox or Sheet setting with a preview or test project, whatever the wording', () => {
    for (const { file, text } of guides) assert.deepEqual(previewOffers(text), [], file);
  });

  it('flags any wording that puts a real setting in a preview, and allows wording that forbids it', () => {
    const section = (sentence) => `## Settings\n| \`GIFTAID_SHEETS_WEBHOOK_URL\` | Text |\n${sentence}\n`;
    for (const bad of [
      'Set `GIFTAID_SHEETS_WEBHOOK_URL` in Preview.',
      'Add these to Production and Preview.',
      'Copy the same values into `mwt-website-test`.',
      'Preview only if you want to test there.',
      'You may also use the preview environment for testing.',
    ]) assert.equal(previewOffers(section(bad)).length, 1, bad);
    for (const good of [
      'Never add these to the Preview environment.',
      'PR previews must not get them.',
      'Don’t copy them to `mwt-website-test`.',
      'Previews have none of these settings.',
      'Add them to Production.',
    ]) assert.deepEqual(previewOffers(section(good)), [], good);
    // Outside a section that names a real setting, a preview may be mentioned freely.
    assert.deepEqual(previewOffers('## Showing the form\nIt also shows on previews.\n'), []);
  });

  it('cites the rule wherever a guide sets a real mailbox or Sheet setting', () => {
    for (const { file, text } of guides) {
      if (PRODUCTION_SETTING.test(text)) assert.match(text, /CLOUDFLARE-CREDENTIALS\.md` §4/, file);
    }
  });
});
