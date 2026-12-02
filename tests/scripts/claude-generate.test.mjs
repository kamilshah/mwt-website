import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildRequest, extractJson, FILES_SCHEMA } from '../../scripts/claude-generate.mjs';

describe('claude-generate', () => {
  it('builds a request with the JSON files schema, fallbacks and a cacheable system prompt', () => {
    const req = buildRequest({ system: 'rules', prompt: 'task' });
    assert.equal(req.model, 'claude-opus-5-5');
    assert.equal(req.output_config.effort, 'high');
    assert.deepEqual(req.output_config.format, { type: 'json_schema', schema: FILES_SCHEMA });
    assert.equal(req.system[0].text, 'rules');
    assert.deepEqual(req.system[0].cache_control, { type: 'ephemeral' });
    assert.deepEqual(req.messages, [{ role: 'user', content: 'task' }]);
    assert.equal(req.fallbacks, 'default');
    assert.ok(req.betas.includes('server-side-fallback-2026-07-01'));
    assert.ok(!('thinking' in req), 'Opus 5.5 thinking is always on; do not send a thinking config');
  });

  it('allows the model and effort to be overridden', () => {
    const req = buildRequest({ system: 's', prompt: 'p' }, { model: 'claude-sonnet-5-5', effort: 'medium' });
    assert.equal(req.model, 'claude-sonnet-5-5');
    assert.equal(req.output_config.effort, 'medium');
  });

  it('extracts JSON text and ignores thinking blocks', () => {
    const msg = {
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: '{"files":[{"path":"app/a.tsx","content":"x"}]}' },
      ],
    };
    assert.equal(JSON.parse(extractJson(msg)).files[0].path, 'app/a.tsx');
  });

  it('rejects refusals, truncated output and invalid JSON', () => {
    assert.throws(() => extractJson({ stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [] }), /declined/);
    assert.throws(() => extractJson({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"files":[' }] }), /max_tokens/);
    assert.throws(() => extractJson({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'not json' }] }));
  });
});
