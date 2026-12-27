import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readSource } from '../src/sources.ts';
import { fakeFetch } from './helpers.ts';

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });

test('reads a GitHub repo and its README', async (t) => {
  fakeFetch(t, {
    'https://api.github.com/repos/a/board': () =>
      Response.json({ full_name: 'A/Board', description: 'Drag cards', homepage: '', language: 'TypeScript', topics: ['dnd'], license: { name: 'MIT License' }, archived: false }),
    'https://api.github.com/repos/a/board/readme': () => new Response('# Board'),
  });
  const source = await readSource({ url: 'https://github.com/a/board', kind: 'github' });
  assert.equal(source.title, 'A/Board');
  for (const part of ['Drag cards', 'TypeScript', 'dnd', 'MIT License', '# Board']) {
    assert.ok(source.content.includes(part), part);
  }
});

test('explains why a repo cannot be read', async (t) => {
  fakeFetch(t, { 'https://api.github.com/repos/a/limited': () => new Response('', { status: 403 }) });
  await assert.rejects(readSource({ url: 'https://github.com/a/gone', kind: 'github' }), /private or doesn't exist/);
  await assert.rejects(readSource({ url: 'https://github.com/a/limited', kind: 'github' }), /limit/);
});

test('reads a video’s title, channel and full description', async (t) => {
  fakeFetch(t, {
    'https://www.youtube.com/oembed?format=json&url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ': () =>
      Response.json({ title: 'SQLite in depth', author_name: 'Some Channel' }),
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ': () =>
      html(String.raw`<script>var x = {"shortDescription":"Line one\nHe said \"hi\"","other":1}</script>`),
  });
  const source = await readSource({ url: 'https://youtu.be/dQw4w9WgXcQ', kind: 'youtube' });
  assert.equal(source.title, 'SQLite in depth');
  assert.ok(source.content.includes('Some Channel'));
  assert.ok(source.content.includes('Line one\nHe said "hi"'));
});

test('explains that a video is private', async (t) => {
  fakeFetch(t, {});
  await assert.rejects(readSource({ url: 'https://youtu.be/dQw4w9WgXcQ', kind: 'youtube' }), /private or doesn't exist/);
});

test('reads the text of a page without its scripts and menus', async (t) => {
  fakeFetch(t, {
    'https://example.com/a': () =>
      html('<title>An article</title><meta name="description" content="Summary"><body><nav>Menu</nav><script>code()</script><p>Real text</p></body>'),
  });
  const { content } = await readSource({ url: 'https://example.com/a', kind: 'web' });
  for (const part of ['An article', 'Summary', 'Real text']) assert.ok(content.includes(part), part);
  assert.ok(!content.includes('Menu') && !content.includes('code()'));
});

test('explains why a page cannot be read', async (t) => {
  fakeFetch(t, {
    'https://example.com/private': () => html('', 401),
    'https://example.com/file': () => new Response('x', { headers: { 'content-type': 'application/zip' } }),
  });
  const read = (path: string) => readSource({ url: `https://example.com/${path}`, kind: 'web' });
  await assert.rejects(read('private'), /sign-in/);
  await assert.rejects(read('file'), /isn't a web page/);
  await assert.rejects(read('missing'), /error \(404\)/);
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(read('offline'), /couldn't be reached/);
});
