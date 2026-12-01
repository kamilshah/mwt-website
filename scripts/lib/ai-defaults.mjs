// Default AI provider settings for the repo's scripts. Gemini is the default everywhere.
//
// Chat-completions scripts (spell check, dictionary sync, PR description) call Gemini's
// OpenAI-compatible endpoint with GEMINI_API_KEY. If only OPENAI_API_KEY is set they fall back
// to OpenAI (OPENAI_BASE_URL may override its endpoint).

export const DEFAULT_PROVIDER = 'gemini';
export const DEFAULT_GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
export const GEMINI_CHAT_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

/**
 * Returns { provider, apiKey, endpoint, model } for an OpenAI-style chat-completions call,
 * or null when no key is configured. `modelVars` are env var names checked in order.
 */
export function chatCompletionsConfig(modelVars = [], env = process.env) {
  const model = modelVars.map((v) => env[v]).find(Boolean);
  if (env.GEMINI_API_KEY) {
    return { provider: 'gemini', apiKey: env.GEMINI_API_KEY, endpoint: GEMINI_CHAT_ENDPOINT, model: model || DEFAULT_GEMINI_MODELS[0] };
  }
  if (env.OPENAI_API_KEY) {
    return {
      provider: 'openai',
      apiKey: env.OPENAI_API_KEY,
      endpoint: env.OPENAI_BASE_URL || 'https://api.openai.com/v1/chat/completions',
      model: model || 'gpt-4o-mini',
    };
  }
  return null;
}
