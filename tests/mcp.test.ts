import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { testApp } from './helpers.ts';

/** Connects a real MCP client to an app without an AI key, so it searches by words. */
async function connect(t: TestContext) {
  const { app, store } = testApp(t, { ai: null });
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://app/mcp'), {
      fetch: async (url, init) => app.request(String(url), init as RequestInit),
    }),
  );
  t.after(() => client.close());
  const search = async (query: string) => {
    const result = await client.callTool({ name: 'search_saved_links', arguments: { query } });
    return (result.content as { text: string }[])[0]!.text;
  };
  return { client, store, search };
}

test('sends agents the instruction to search on their own', async (t) => {
  const { client } = await connect(t);
  assert.match(client.getInstructions() ?? '', /start a new project[\s\S]*wait for the answer/);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ['search_saved_links']);
  assert.equal(tools[0]?.annotations?.readOnlyHint, true);
});

test('returns matching links with their metadata', async (t) => {
  const { store, search } = await connect(t);
  store.add({ url: 'https://github.com/a/tasks', key: 'github:a/tasks', kind: 'github' });
  store.setReady(1, 'a/tasks', 'A drag-and-drop task board for React.');
  const text = await search('kanban board, drag-and-drop task board');
  assert.ok(text.includes('https://github.com/a/tasks'));
  assert.ok(text.includes('A drag-and-drop task board for React.'));
  assert.match(await search('email newsletter'), /No saved link fits/);
});

test('leaves out links without metadata', async (t) => {
  const { store, search } = await connect(t);
  store.add({ url: 'https://github.com/a/tasks', key: 'github:a/tasks', kind: 'github' });
  assert.match(await search('tasks'), /No saved link fits/);
});
