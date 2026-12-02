// The one AI configuration for every script and workflow (T-038). Gemini is the default (BAU provider).
//
//   AI_PROVIDER     gemini (default) | claude: used by the AI review and the Dev & Tester agent.
//   GEMINI_MODELS   comma-separated Gemini models, tried in order (default DEFAULT_GEMINI_MODELS).
//   CLAUDE_MODEL    Claude model when AI_PROVIDER=claude (default per task, DEFAULT_CLAUDE_MODELS).
//   Keys: GEMINI_API_KEY, ANTHROPIC_API_KEY (GitHub secrets).
//
// Spell check, dictionary suggestions and PR descriptions are small chat-completion jobs that always use
// Gemini's OpenAI-compatible endpoint with GEMINI_API_KEY. OpenAI is no longer used.
// Workflows map the older variables (AGENT_PROVIDER, AI_REVIEW_PROVIDER, CLAUDE_REVIEW_MODEL) onto these
// names as fallbacks until they are deleted from the repository settings.

export const AI_PROVIDERS = ['gemini', 'claude'];
export const DEFAULT_PROVIDER = 'gemini';
export const DEFAULT_GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];
export const DEFAULT_CLAUDE_MODELS = { agent: 'claude-opus-5-5', review: 'claude-sonnet-5-5' };
export const GEMINI_CHAT_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

/** The configured provider; an unknown value is an error rather than a silent fallback. */
export function aiProvider(env = process.env) {
  const p = String(env.AI_PROVIDER || DEFAULT_PROVIDER).trim().toLowerCase();
  if (!AI_PROVIDERS.includes(p)) throw new Error(`AI_PROVIDER must be one of ${AI_PROVIDERS.join(', ')} (got "${p}")`);
  return p;
}

/** Gemini models to try in order. */
export function geminiModels(env = process.env) {
  const list = String(env.GEMINI_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
  return list.length ? list : [...DEFAULT_GEMINI_MODELS];
}

/** Claude model for a task ("agent" or "review"). */
export function claudeModel(task, env = process.env) {
  return env.CLAUDE_MODEL || DEFAULT_CLAUDE_MODELS[task] || DEFAULT_CLAUDE_MODELS.review;
}

/**
 * Returns { provider, apiKey, endpoint, model } for a Gemini chat-completions call, or null when
 * GEMINI_API_KEY is not set (the caller then skips its AI step).
 */
export function chatCompletionsConfig(env = process.env) {
  if (!env.GEMINI_API_KEY) return null;
  return { provider: 'gemini', apiKey: env.GEMINI_API_KEY, endpoint: GEMINI_CHAT_ENDPOINT, model: geminiModels(env)[0] };
}
