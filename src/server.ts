import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { createAi } from './ai.ts';
import { createApp } from './app.ts';
import { openStore } from './db.ts';
import { createDescriber } from './describe.ts';
import { readSource } from './sources.ts';

const dataFolder = process.env.DATA_DIR || 'data';
const port = Number(process.env.PORT || 3000);

mkdirSync(dataFolder, { recursive: true });
const store = openStore(join(dataFolder, 'bookmarks.db'));
const ai = createAi(process.env);
const describer = createDescriber(store, ai, (link) => readSource(link, process.env.GITHUB_TOKEN));

if (ai) console.log(`Descriptions are written by ${ai.name}.`);
else console.warn('No AI key is set, so links are saved without descriptions. See .env.example.');

// Picks up links that were interrupted by a restart, or saved before the key was set.
for (const link of store.listUndescribed()) describer.add(link.id);

const server = serve({ fetch: createApp({ store, ai, describer }).fetch, port }, () =>
  console.log(`Smart Bookmarks is running on port ${port}.`),
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    store.close();
    process.exit(0);
  });
}
