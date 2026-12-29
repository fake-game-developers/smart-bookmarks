import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { z } from 'zod';
import { createAi } from '../src/ai.ts';

const schema = z.object({ title: z.string() });
const request = { schema, system: 'Rules', context: 'Library', prompt: 'Question' };

/** Answers the SDK's requests, and returns the bodies it sent. */
function stubApi(t: TestContext, answer: () => Response) {
  const sent: { url: string; body: any }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init: RequestInit) => {
    sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return answer();
  });
  return sent;
}

const claudeReply = (stop_reason: string, text = '{"title":"Hono"}') =>
  Response.json({
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason,
    stop_sequence: null, content: [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 },
  });

test('needs a key for the chosen provider, and only that one', () => {
  assert.equal(createAi({}), null);
  assert.equal(createAi({ ANTHROPIC_API_KEY: 'a' })?.name, 'Claude');
  assert.equal(createAi({ AI_PROVIDER: 'chatgpt', ANTHROPIC_API_KEY: 'a' }), null);
  assert.equal(createAi({ AI_PROVIDER: 'chatgpt', OPENAI_API_KEY: 'a' })?.name, 'ChatGPT');
  assert.throws(() => createAi({ AI_PROVIDER: 'other' }), /claude, chatgpt, claude-code/);
});

test('Claude returns an answer in the asked shape', async (t) => {
  const sent = stubApi(t, () => claudeReply('end_turn'));
  assert.deepEqual(await createAi({ ANTHROPIC_API_KEY: 'a' })!.generate(request), { title: 'Hono' });
  assert.equal(sent[0]?.body.model, 'claude-opus-5-6');
  assert.equal(sent[0]?.body.output_config.format.type, 'json_schema');
});

test('Claude refusals and bad keys become readable errors', async (t) => {
  stubApi(t, () => claudeReply('refusal', ''));
  await assert.rejects(createAi({ ANTHROPIC_API_KEY: 'a' })!.generate(request), /Claude/);
  t.mock.restoreAll();
  stubApi(t, () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'x' } }, { status: 401 }));
  await assert.rejects(createAi({ ANTHROPIC_API_KEY: 'a' })!.generate(request), /Claude rejected the API key/);
});

test('ChatGPT returns an answer in the asked shape', async (t) => {
  const sent = stubApi(t, () =>
    Response.json({
      id: 'resp_1', object: 'response', status: 'completed', model: 'gpt-6.3-astra',
      output: [{ type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: '{"title":"Hono"}', annotations: [] }] }],
    }),
  );
  const ai = createAi({ AI_PROVIDER: 'chatgpt', OPENAI_API_KEY: 'a', OPENAI_MODEL: 'gpt-6-luna' })!;
  assert.deepEqual(await ai.generate(request), { title: 'Hono' });
  assert.equal(sent[0]?.body.model, 'gpt-6-luna');
  assert.equal(sent[0]?.body.text.format.strict, true);
});
