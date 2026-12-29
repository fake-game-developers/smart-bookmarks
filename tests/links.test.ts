import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { AiError } from '../src/ai.ts';
import { type Link, openStore } from '../src/db.ts';
import { UnreadableError } from '../src/sources.ts';
import { fakeAi, temporaryDatabase, testApp } from './helpers.ts';

test('saves a link at once and adds its metadata afterwards', async (t) => {
  const reading = Promise.withResolvers<{ title: string; content: string }>();
  const { app, describer, save } = testApp(t, { readSource: () => reading.promise });

  const response = await save('https://github.com/honojs/hono');
  assert.equal(response.status, 201);
  assert.equal((await response.json()).link.status, 'pending');

  reading.resolve({ title: 'honojs/hono', content: 'README' });
  await describer.idle();
  const [link] = (await (await app.request('/api/links')).json()) as Link[];
  assert.equal(link?.status, 'ready');
  assert.equal(link?.title, 'honojs/hono');
  assert.equal(link?.description, 'Description from the AI');
});

test('saving a link again changes nothing', async (t) => {
  const { store, describer, save } = testApp(t);
  await save('https://github.com/honojs/hono');
  await describer.idle();
  const before = store.list();

  const response = await save('http://www.github.com/HonoJS/hono/');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).created, false);
  await describer.idle();
  assert.deepEqual(store.list(), before);
});

test('rejects text that is not a web address with a message', async (t) => {
  const { store, save } = testApp(t);
  for (const text of ['kanban board', '', null, 5]) {
    const response = await save(text);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /isn't a web address/);
  }
  assert.equal(store.list().length, 0);
});

test('other websites cannot save links', async (t) => {
  const { app, store } = testApp(t);
  const response = await app.request('/api/links', {
    method: 'POST',
    headers: { 'content-type': 'text/plain', origin: 'https://other.example' },
    body: JSON.stringify({ url: 'https://example.com' }),
  });
  assert.equal(response.status, 403);
  assert.equal(store.list().length, 0);
});

const failures = {
  'no AI': { ai: null, message: /No AI is set up/ },
  'the AI fails': {
    ai: fakeAi(() => {
      throw new AiError("Claude couldn't be reached.");
    }),
    message: /couldn't be reached/,
  },
  'the link is unreadable': {
    readSource: async () => {
      throw new UnreadableError('This repo is private');
    },
    message: /private/,
  },
  'the page is a sign-in page': {
    ai: fakeAi(() => ({ readable: false, title: 'Sign in', description: 'A sign-in page' })),
    message: /sign-in/,
  },
};
for (const [name, { message, ...options }] of Object.entries(failures)) {
  test(`keeps the link when ${name}`, async (t) => {
    const { store, describer, save } = testApp(t, options);
    await save('https://github.com/honojs/hono');
    await describer.idle();
    const [link] = store.list();
    assert.equal(link?.status, 'failed');
    assert.equal(link?.description, null);
    assert.match(link?.error ?? '', message);
  });
}

test('a failed link can be tried again', async (t) => {
  let works = false;
  const { app, store, describer, save } = testApp(t, {
    readSource: async () => {
      if (!works) throw new UnreadableError('down');
      return { content: 'content' };
    },
  });
  await save('https://example.com/a');
  await describer.idle();
  works = true;
  await app.request('/api/links/1/retry', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  await describer.idle();
  assert.equal(store.get(1)?.status, 'ready');
  assert.equal(store.get(1)?.error, null);
});

test('links survive a restart, and the database is created only once', (t) => {
  const path = temporaryDatabase(t);
  const first = openStore(path);
  first.add({ url: 'https://example.com/', key: 'web:example.com', kind: 'web' });
  first.close();
  const second = openStore(path);
  assert.equal(second.list()[0]?.url, 'https://example.com/');
  second.close();
});

test('refuses a database from a newer version instead of damaging it', (t) => {
  const path = temporaryDatabase(t);
  openStore(path).close();
  const db = new DatabaseSync(path);
  db.exec('PRAGMA user_version = 999');
  db.close();
  assert.throws(() => openStore(path), /newer version/);
});

test('serves the page, its font and the health check', async (t) => {
  const { app } = testApp(t);
  for (const path of ['/', '/app.js', '/style.css', '/icon.svg', '/fonts/standard.css', '/health']) {
    assert.equal((await app.request(path)).status, 200, path);
  }
});
