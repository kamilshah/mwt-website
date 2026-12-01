#!/usr/bin/env node
// Calls the Gemini generateContent API with retries and model fallback, and writes the
// first candidate's text to an output file. Used by the AI agent workflows.
//
// Usage: node scripts/gemini-generate.mjs [--json-files] <request.json> <out.txt> [model ...]
//   request.json: a Gemini generateContent body, or { "system": "...", "prompt": "..." }
//   --json-files  ask Gemini for JSON matching { files: [{ path, content }] } (see apply-agent-files.mjs)
// Env:   GEMINI_API_KEY (required), GEMINI_MODELS (comma-separated, optional default list)
// Exit:  0 with text written, 3 if no model returned text.

import { readFileSync, writeFileSync } from 'node:fs';

import { DEFAULT_GEMINI_MODELS as DEFAULT_MODELS } from './lib/ai-defaults.mjs';

const argv = process.argv.slice(2);
const jsonFiles = argv.includes('--json-files');
const [requestPath, outPath, ...cliModels] = argv.filter((a) => a !== '--json-files');
if (!requestPath || !outPath) {
  console.error('Usage: node scripts/gemini-generate.mjs <request.json> <out.txt> [model ...]');
  process.exit(2);
}
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error('GEMINI_API_KEY is not set.');
  process.exit(2);
}

const models = cliModels.length
  ? cliModels
  : (process.env.GEMINI_MODELS || '').split(',').map((m) => m.trim()).filter(Boolean);
export const FILES_SCHEMA = {
  type: 'OBJECT',
  properties: {
    files: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { path: { type: 'STRING' }, content: { type: 'STRING' } },
        required: ['path', 'content'],
      },
    },
  },
  required: ['files'],
};

let request = JSON.parse(readFileSync(requestPath, 'utf8'));
// Provider-neutral request ({ system, prompt }, as built by the agent workflows).
if (typeof request.system === 'string' && typeof request.prompt === 'string') {
  request = {
    systemInstruction: { parts: [{ text: request.system }] },
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
  };
}
if (jsonFiles) {
  request.generationConfig = {
    ...(request.generationConfig ?? {}),
    responseMimeType: 'application/json',
    responseSchema: FILES_SCHEMA,
  };
}
const body = JSON.stringify(request);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const model of models.length ? models : DEFAULT_MODELS) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
          body,
          signal: AbortSignal.timeout(120_000),
        },
      );
      const json = await res.json().catch(() => ({}));
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (res.ok && text) {
        writeFileSync(outPath, text);
        console.log(`Response received from ${model}.`);
        process.exit(0);
      }
      // Log status and API error message only; never the request (it may contain repo content).
      console.error(`${model} attempt ${attempt}: HTTP ${res.status} ${json?.error?.message ?? 'empty response'}`);
    } catch (err) {
      console.error(`${model} attempt ${attempt}: ${err.message}`);
    }
    await sleep(attempt * 4000);
  }
}
console.error('No model returned a response.');
process.exit(3);
