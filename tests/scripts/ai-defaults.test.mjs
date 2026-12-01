import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chatCompletionsConfig, DEFAULT_GEMINI_MODELS, GEMINI_CHAT_ENDPOINT } from '../../scripts/lib/ai-defaults.mjs';

describe('ai-defaults', () => {
  it('defaults to Gemini when GEMINI_API_KEY is set, even if an OpenAI key exists', () => {
    const c = chatCompletionsConfig(['SPELLCHECK_MODEL'], { GEMINI_API_KEY: 'g', OPENAI_API_KEY: 'o' });
    assert.equal(c.provider, 'gemini');
    assert.equal(c.endpoint, GEMINI_CHAT_ENDPOINT);
    assert.equal(c.model, DEFAULT_GEMINI_MODELS[0]);
  });

  it('honours a configured model', () => {
    assert.equal(chatCompletionsConfig(['M'], { GEMINI_API_KEY: 'g', M: 'gemini-3.8-flash' }).model, 'gemini-3.8-flash');
  });

  it('falls back to OpenAI only when no Gemini key is set, and to null with no keys', () => {
    assert.equal(chatCompletionsConfig([], { OPENAI_API_KEY: 'o' }).provider, 'openai');
    assert.equal(chatCompletionsConfig([], {}), null);
  });
});
