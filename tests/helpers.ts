import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Ai } from '../src/ai.ts';
import { createApp } from '../src/app.ts';
import { openStore } from '../src/db.ts';
import { createDescriber } from '../src/describe.ts';
import type { Source } from '../src/sources.ts';

export function temporaryDatabase(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'smart-bookmarks-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, 'bookmarks.db');
}

/** An AI that answers with whatever the function returns. */
export function fakeAi(answer: (request: { system: string; context?: string; prompt: string }) => unknown): Ai {
  return { name: 'Fake', generate: async (request) => request.schema.parse(await answer(request)) as never };
}

export const describingAi = fakeAi(() => ({
  readable: true,
  title: 'Title from the AI',
  description: 'Description from the AI',
}));

export function testApp(
  t: TestContext,
  {
    ai = describingAi,
    readSource = async () => ({ content: 'content' }),
  }: { ai?: Ai | null; readSource?: () => Promise<Source> } = {},
) {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const describer = createDescriber(store, ai, readSource);
  const app = createApp({ store, ai, describer });
  const save = (url: unknown) =>
    app.request('/api/links', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url }),
    });
  return { app, store, describer, save };
}

/** Replaces fetch for one test. Unlisted addresses answer 404. */
export function fakeFetch(t: TestContext, pages: Record<string, () => Response>) {
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    const url = input instanceof Request ? input.url : String(input);
    return pages[url]?.() ?? new Response('not found', { status: 404 });
  });
}
