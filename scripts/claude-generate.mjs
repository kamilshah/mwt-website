#!/usr/bin/env node
// Asks Claude for whole files as JSON ({ files: [{ path, content }] }) and writes the
// response to a file for scripts/apply-agent-files.mjs. Used by the Developer and Tester
// agents in agent-dev-tester.yml.
//
// Usage: node scripts/claude-generate.mjs <request.json> <out.json>
//   request.json: { "system": "<role and rules>", "prompt": "<task and repository context>" }
// Env:   ANTHROPIC_API_KEY (required)
//        CLAUDE_MODEL  (optional, default DEFAULT_CLAUDE_MODELS.agent in scripts/lib/ai-defaults.mjs)
//        CLAUDE_EFFORT (optional, default high)
// Exit:  0 JSON written, 2 bad usage/config, 3 no usable response (error, refusal, truncation).

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { claudeModel } from './lib/ai-defaults.mjs';

export const FILES_SCHEMA = {
  type: 'object',
  properties: {
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Repository-relative path, e.g. app/about-us/page.tsx' },
          content: { type: 'string', description: 'The complete file content (not a diff)' },
        },
        required: ['path', 'content'],
        additionalProperties: false,
      },
    },
  },
  required: ['files'],
  additionalProperties: false,
};

/** Builds the Messages API request. Exported for tests. */
export function buildRequest({ system, prompt }, { model = claudeModel('agent', {}), effort = 'high' } = {}) {
  return {
    model,
    max_tokens: 64000,
    // Stable instructions first so repeated runs can reuse the cached prefix.
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: prompt }],
    output_config: {
      effort,
      format: { type: 'json_schema', schema: FILES_SCHEMA },
    },
    // If the model declines on policy grounds, the API retries on a fallback model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  };
}

/** Returns the JSON text from a final message, or throws with a reason. Exported for tests. */
export function extractJson(message) {
  if (message.stop_reason === 'refusal') {
    throw new Error(`model declined the request (category: ${message.stop_details?.category ?? 'unknown'})`);
  }
  if (message.stop_reason === 'max_tokens') {
    throw new Error('response was cut off at max_tokens; ask for fewer files per requirement');
  }
  const text = message.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  JSON.parse(text); // throws if not valid JSON
  return text;
}

async function main() {
  const [requestPath, outPath] = process.argv.slice(2);
  if (!requestPath || !outPath) {
    console.error('Usage: node scripts/claude-generate.mjs <request.json> <out.json>');
    process.exit(2);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set.');
    process.exit(2);
  }

  const input = JSON.parse(readFileSync(requestPath, 'utf8'));
  if (typeof input.system !== 'string' || typeof input.prompt !== 'string') {
    console.error('request.json needs string "system" and "prompt" fields.');
    process.exit(2);
  }

  // Loaded here, not at the top, so the exported helpers can be tested without node_modules
  // (the Unit Tests workflow runs without installing dependencies).
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ maxRetries: 4 });
  const params = buildRequest(input, {
    model: claudeModel('agent'),
    effort: process.env.CLAUDE_EFFORT || undefined,
  });

  try {
    // Streaming avoids HTTP timeouts on long, multi-file responses.
    const stream = client.beta.messages.stream(params);
    const message = await stream.finalMessage();
    const json = extractJson(message);
    writeFileSync(outPath, json);
    const u = message.usage;
    // Log model and token counts only; never the prompt or response (they contain repository content).
    console.log(
      `Response received from ${message.model} (input ${u.input_tokens}, cached ${u.cache_read_input_tokens ?? 0}, output ${u.output_tokens} tokens).`,
    );
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      console.error('Claude API rejected the key (check the ANTHROPIC_API_KEY secret).');
    } else if (err instanceof Anthropic.RateLimitError) {
      console.error('Claude API rate limit hit after retries; try again later.');
    } else if (err instanceof Anthropic.BadRequestError) {
      console.error(`Claude API rejected the request: ${err.message}`);
    } else if (err instanceof Anthropic.APIConnectionError) {
      console.error(`Could not reach the Claude API: ${err.message}`);
    } else if (err instanceof Anthropic.APIError) {
      console.error(`Claude API error ${err.status}: ${err.message}`);
    } else {
      console.error(`No usable response: ${err.message}`);
    }
    process.exit(3);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) await main();
