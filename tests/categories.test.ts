import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { type TestContext, test } from 'node:test';
import { type Link, openStore } from '../src/db.ts';
import { temporaryDatabase, testApp } from './helpers.ts';

function categoryApp(t: TestContext, options?: Parameters<typeof testApp>[1]) {
  const { app, store, describer } = testApp(t, options);
  const send = async (method: string, path: string, body: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, ...((await response.json()) as { link: Link; error?: string }) };
  };
  return { store, describer, send };
}

test('saves a link in a category, and spells the category one way', async (t) => {
  const { send } = categoryApp(t);
  const first = await send('POST', '/api/links', { url: 'example.com/a', category: ' Development ' });
  const second = await send('POST', '/api/links', { url: 'example.com/b', category: 'development' });
  const none = await send('POST', '/api/links', { url: 'example.com/c', category: ' ' });
  assert.deepEqual([first, second, none].map(({ link }) => link.category), ['Development', 'Development', null]);
});

test('changes and removes a category, and leaves the rest of the link alone', async (t) => {
  const { send, store, describer } = categoryApp(t);
  await send('POST', '/api/links', { url: 'example.com/a' });
  await describer.idle();
  const before = { ...store.get(1)! };
  assert.deepEqual((await send('PATCH', '/api/links/1', { category: 'Games' })).link, { ...before, category: 'Games' });
  assert.deepEqual((await send('PATCH', '/api/links/1', { category: '' })).link, before);
  assert.match((await send('PATCH', '/api/links/1', { category: 'x'.repeat(51) })).error!, /at most 50/);
  assert.equal((await send('PATCH', '/api/links/9', { category: 'Games' })).status, 404);
});

test('saving a link again keeps its category', async (t) => {
  const { send } = categoryApp(t);
  await send('POST', '/api/links', { url: 'example.com/a', category: 'Games' });
  assert.equal((await send('POST', '/api/links', { url: 'example.com/a', category: 'Work' })).link.category, 'Games');
});

const known = { url: 'https://github.com/a/tasks', title: 'a/tasks', description: 'A task board' };

test('a description that came along is kept and searchable without an AI', async (t) => {
  const { send, store, describer } = categoryApp(t, { ai: null });
  await send('POST', '/api/links', known);
  await describer.idle();
  assert.equal(store.get(1)?.status, 'failed');
  assert.deepEqual(store.listSearchable().map((link) => link.description), ['A task board']);
});

test('the AI replaces a description that came along', async (t) => {
  const { send, store, describer } = categoryApp(t);
  await send('POST', '/api/links', known);
  await describer.idle();
  assert.equal(store.get(1)?.description, 'Description from the AI');
});

test('a database from before categories keeps its links', (t) => {
  const path = temporaryDatabase(t);
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE links (
      id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', title TEXT, description TEXT, error TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    ) STRICT;
    INSERT INTO links (url, key, kind, status, title, description)
      VALUES ('https://example.com/', 'web:example.com', 'web', 'ready', 'Example', 'An example');
    PRAGMA user_version = 1`);
  old.close();
  const store = openStore(path);
  store.setCategory(1, 'Work');
  const [link] = store.list();
  store.close();
  assert.deepEqual([link?.title, link?.description, link?.category], ['Example', 'An example', 'Work']);
});
