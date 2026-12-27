import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLink } from '../src/urls.ts';

const key = (text: string) => parseLink(text)?.key;

test('rejects text that is not a web address', () => {
  for (const text of ['', '  ', 'hello', 'kanban board', 'javascript:alert(1)', 'ftp://example.com/a', 'mailto:a@b.co', 'https://', 'file:///etc/passwd', 'https://user:pass@example.com']) {
    assert.equal(parseLink(text), null, text);
  }
});

test('accepts addresses with and without https://', () => {
  assert.equal(parseLink(' github.com/honojs/hono ')?.url, 'https://github.com/honojs/hono');
  assert.equal(parseLink('http://localhost:3000/docs')?.kind, 'web');
});

test('recognises the same repo however it is written', () => {
  for (const text of ['http://www.github.com/HonoJS/hono/', 'https://github.com/honojs/hono.git', 'github.com/honojs/hono?tab=readme#install']) {
    assert.equal(key(text), 'github:honojs/hono', text);
  }
});

test('treats pages inside a repo and GitHub’s own pages as normal pages', () => {
  assert.equal(parseLink('https://github.com/honojs/hono/issues/1')?.kind, 'web');
  assert.equal(parseLink('https://github.com/topics/kanban')?.kind, 'web');
  assert.equal(parseLink('https://github.com/honojs')?.kind, 'web');
});

test('recognises the same video however it is written', () => {
  for (const text of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30s', 'https://youtu.be/dQw4w9WgXcQ?si=abc', 'https://m.youtube.com/shorts/dQw4w9WgXcQ']) {
    assert.equal(key(text), 'youtube:dQw4w9WgXcQ', text);
  }
  assert.equal(parseLink('https://www.youtube.com/@channel')?.kind, 'web');
});

test('ignores tracking, trailing slashes and scroll positions, but not real differences', () => {
  assert.equal(key('https://www.example.com/a/?utm_source=x#part'), key('http://example.com/a'));
  assert.notEqual(key('https://example.com/a?page=2'), key('https://example.com/a'));
  assert.notEqual(key('https://example.com/#/a'), key('https://example.com/#/b'));
});
