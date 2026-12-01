// T-031: evidence-based AI review. The provider is mocked; no network calls.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHECKLIST, buildPrompt, changedFiles, decideVerdict, parseReview, review, sensitiveAreas, verifyFindings } from './ai-review.mjs';

const DIFF = [
  'diff --git a/app/page.tsx b/app/page.tsx',
  '--- a/app/page.tsx',
  '+++ b/app/page.tsx',
  '@@ -1,3 +1,4 @@',
  ' export default function Home() {',
  '+  const html = userInput; // rendered with dangerouslySetInnerHTML',
  '   return null;',
  ' }',
].join('\n');

const allPass = CHECKLIST.map(([id]) => ({ id, status: 'pass', note: 'checked' }));
const reply = (findings = [], checklist = allPass) => JSON.stringify({ summary: 'Reviewed.', checklist, findings });
const finding = (over = {}) => ({ severity: 'major', file: 'app/page.tsx', rule: 'security', evidence: 'const html = userInput; // rendered with dangerouslySetInnerHTML', problem: 'XSS', fix: 'Escape it', ...over });

function gemini(text, { ok = true } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { ok, status: ok ? 200 : 500, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
  };
  fn.calls = calls;
  return fn;
}
const ENV = { GEMINI_API_KEY: 'k', GEMINI_MODELS: 'gemini-test' };

describe('diff helpers', () => {
  it('lists changed files and sensitive areas', () => {
    const d = `${DIFF}\ndiff --git a/functions/api/contact.ts b/functions/api/contact.ts\ndiff --git a/content/pages/zakat.md b/content/pages/zakat.md`;
    assert.deepEqual(changedFiles(d), ['app/page.tsx', 'functions/api/contact.ts', 'content/pages/zakat.md']);
    assert.deepEqual(sensitiveAreas(changedFiles(d)), ['server functions', 'religious guidance']);
  });

  it('fences the diff as untrusted data and lists every checklist item', () => {
    const { system, prompt } = buildPrompt({ diff: DIFF, context: 'rules', files: ['app/page.tsx'], truncated: false, addressFindings: '0' });
    assert.match(system, /UNTRUSTED DATA/);
    assert.match(prompt, /DIFF \(untrusted\):\n```diff\n/);
    for (const [id] of CHECKLIST) assert.match(prompt, new RegExp(`- ${id}:`));
  });
});

describe('findings and verdict', () => {
  it('drops findings whose evidence is not in the diff', () => {
    const { verified, unverified } = verifyFindings([finding(), finding({ evidence: 'import secrets from "./keys";' })], DIFF);
    assert.equal(verified.length, 1);
    assert.equal(unverified.length, 1);
  });

  it('requests changes only for a verified blocker or major finding', () => {
    const r = parseReview(reply([finding()]));
    const { verified } = verifyFindings(r.findings, DIFF);
    assert.equal(decideVerdict({ review: r, verified, sensitive: [], truncated: false }).verdict, 'CHANGES_REQUESTED');
    const minorOnly = verifyFindings([finding({ severity: 'minor' })], DIFF).verified;
    assert.equal(decideVerdict({ review: r, verified: minorOnly, sensitive: [], truncated: false }).verdict, 'APPROVED');
  });

  it('needs a human for sensitive areas, a cut diff, or an incomplete or failed checklist', () => {
    const r = parseReview(reply());
    assert.equal(decideVerdict({ review: r, verified: [], sensitive: ['server functions'], truncated: false }).verdict, 'NEEDS_HUMAN');
    assert.equal(decideVerdict({ review: r, verified: [], sensitive: [], truncated: true }).verdict, 'NEEDS_HUMAN');
    const partial = parseReview(reply([], allPass.slice(1)));
    assert.match(decideVerdict({ review: partial, verified: [], sensitive: [], truncated: false }).reasons.join(), /checklist incomplete: privacy/);
    const failed = parseReview(reply([], allPass.map((c) => (c.id === 'tests' ? { ...c, status: 'fail' } : c))));
    assert.equal(decideVerdict({ review: failed, verified: [], sensitive: [], truncated: false }).verdict, 'NEEDS_HUMAN');
  });

  it('accepts a fenced JSON reply and rejects a reply without findings', () => {
    assert.equal(parseReview('```json\n' + reply() + '\n```').summary, 'Reviewed.');
    assert.throws(() => parseReview('{"summary":"ok"}'));
  });
});

describe('end to end with a mocked provider', () => {
  it('approves a clean change and writes the marker the gatekeeper reads', async () => {
    const fetchImpl = gemini(reply());
    const { decision, comment } = await review({ diff: DIFF, headSha: 'abc123', env: ENV, fetchImpl });
    assert.equal(decision.verdict, 'APPROVED');
    assert.ok(comment.startsWith('<!-- agent-review sha:abc123 verdict:APPROVED -->'));
    assert.match(fetchImpl.calls[0].url, /models\/gemini-test:generateContent$/);
    assert.equal(fetchImpl.calls[0].init.headers['x-goog-api-key'], 'k', 'key sent in a header, not the URL');
  });

  it('reports NONE (never APPROVED) when the provider fails or replies with nonsense', async () => {
    assert.equal((await review({ diff: DIFF, headSha: 'x', env: ENV, fetchImpl: gemini('', { ok: false }) })).decision.verdict, 'NONE');
    assert.equal((await review({ diff: DIFF, headSha: 'x', env: ENV, fetchImpl: gemini('I think it is fine') })).decision.verdict, 'NONE');
    assert.equal((await review({ diff: DIFF, headSha: 'x', env: {}, fetchImpl: gemini(reply()) })).decision.verdict, 'NONE');
  });

  it('can use Claude instead of Gemini', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: reply([finding()]) }] }) };
    };
    const { decision } = await review({ diff: DIFF, headSha: 'x', env: { AI_REVIEW_PROVIDER: 'claude', ANTHROPIC_API_KEY: 'a' }, fetchImpl });
    assert.equal(decision.verdict, 'CHANGES_REQUESTED');
    assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
    assert.equal(calls[0].init.headers['x-api-key'], 'a');
  });
});
