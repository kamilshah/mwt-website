// T-038: one AI configuration (scripts/lib/ai-defaults.mjs) for every script and workflow.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  aiProvider,
  chatCompletionsConfig,
  claudeModel,
  DEFAULT_CLAUDE_MODELS,
  DEFAULT_GEMINI_MODELS,
  GEMINI_CHAT_ENDPOINT,
  geminiModels,
} from '../../scripts/lib/ai-defaults.mjs';

describe('ai-defaults', () => {
  it('uses Gemini unless AI_PROVIDER says claude, and rejects anything else', () => {
    assert.equal(aiProvider({}), 'gemini');
    assert.equal(aiProvider({ AI_PROVIDER: 'Claude' }), 'claude');
    assert.throws(() => aiProvider({ AI_PROVIDER: 'openai' }), /AI_PROVIDER must be one of gemini, claude/);
  });

  it('reads the Gemini model list and the Claude model from one place', () => {
    assert.deepEqual(geminiModels({}), DEFAULT_GEMINI_MODELS);
    assert.deepEqual(geminiModels({ GEMINI_MODELS: ' a , b ,' }), ['a', 'b']);
    assert.equal(claudeModel('agent', {}), DEFAULT_CLAUDE_MODELS.agent);
    assert.equal(claudeModel('review', {}), DEFAULT_CLAUDE_MODELS.review);
    assert.equal(claudeModel('review', { CLAUDE_MODEL: 'x' }), 'x');
  });

  it('runs chat jobs on Gemini only, and skips them without a Gemini key', () => {
    const c = chatCompletionsConfig({ GEMINI_API_KEY: 'g', GEMINI_MODELS: 'gemini-3.8-flash' });
    assert.deepEqual(c, { provider: 'gemini', apiKey: 'g', endpoint: GEMINI_CHAT_ENDPOINT, model: 'gemini-3.8-flash' });
    assert.equal(chatCompletionsConfig({ OPENAI_API_KEY: 'o' }), null, 'OpenAI is no longer used');
  });

  it('leaves no OpenAI settings or per-task model variables in the workflows', () => {
    for (const f of readdirSync('.github/workflows')) {
      const text = readFileSync(`.github/workflows/${f}`, 'utf8');
      assert.doesNotMatch(text, /OPENAI_|SPELLCHECK_MODEL|PR_DESCRIPTION_MODEL/, f);
    }
  });
});
