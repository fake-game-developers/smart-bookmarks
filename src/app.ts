import { fileURLToPath } from 'node:url';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import type { Ai } from './ai.ts';
import type { Store } from './db.ts';
import type { Describer } from './describe.ts';
import { handleMcp } from './mcp.ts';
import { searchLinks } from './search.ts';
import { parseLink } from './urls.ts';

const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export function createApp({ store, ai, describer }: { store: Store; ai: Ai | null; describer: Describer }) {
  const app = new Hono();
  const search = (query: string) => searchLinks(ai, store.listReady(), query);

  // Stops other websites open in the same browser from saving links here.
  app.use('/api/*', csrf());

  app.get('/health', (c) => c.json({ ok: true }));

  app.get('/api/links', (c) => c.json(store.list()));

  app.post('/api/links', async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const text = body && typeof body === 'object' && 'url' in body ? body.url : null;
    const address = typeof text === 'string' ? parseLink(text) : null;
    if (!address) {
      return c.json({ error: "That isn't a web address. Paste a full link, such as https://github.com/owner/repo." }, 400);
    }
    const { link, created } = store.add(address);
    if (created) describer.add(link.id);
    return c.json({ link, created }, created ? 201 : 200);
  });

  app.post('/api/links/:id{\\d+}/retry', (c) => {
    const link = store.get(Number(c.req.param('id')));
    if (!link) return c.json({ error: 'This link no longer exists.' }, 404);
    if (link.status === 'failed') describer.add(link.id);
    return c.json({ link: store.get(link.id) });
  });

  app.get('/api/search', async (c) => {
    const query = c.req.query('q')?.trim();
    if (!query) return c.json({ error: 'Add what to search for as ?q=' }, 400);
    return c.json(await search(query));
  });

  app.all('/mcp', (c) => handleMcp(c.req.raw, search));

  app.use(
    '/fonts/*',
    serveStatic({
      root: folder('../node_modules/@fontsource-variable/bricolage-grotesque'),
      rewriteRequestPath: (path) => path.replace(/^\/fonts/, ''),
    }),
  );
  app.use('/*', serveStatic({ root: folder('../public') }));

  return app;
}
