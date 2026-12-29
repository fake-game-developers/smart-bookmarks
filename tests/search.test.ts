import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiError } from '../src/ai.ts';
import type { Link } from '../src/db.ts';
import { searchByWords, searchLinks } from '../src/search.ts';
import { fakeAi } from './helpers.ts';

const link = (id: number, title: string, description: string): Link => ({
  id, title, description, url: `https://github.com/${title}`, kind: 'github', status: 'ready', error: null,
  category: null, createdAt: '',
});
const links = [
  link(1, 'a/tasks', 'A drag-and-drop task board for React, like Trello, with swimlanes.'),
  link(2, 'b/pdf', 'Creates PDF invoices from HTML templates in Node.js.'),
  link(3, 'c/kanban', 'Kanban boards for Vue.'),
];
const ids = (matches: { link: Link }[]) => matches.map((match) => match.link.id);

test('the AI search keeps the AI’s order and reasons, and drops links it made up', async () => {
  const ai = fakeAi(({ context, prompt }) => {
    assert.ok(context?.includes('swimlanes') && prompt.includes('kanban'));
    return { matches: [{ id: 3, reason: 'Fits' }, { id: 99, reason: 'Made up' }, { id: 1, reason: 'Also' }, { id: 3, reason: 'Twice' }] };
  });
  const matches = await searchLinks(ai, links, 'kanban board');
  assert.deepEqual(ids(matches), [3, 1]);
  assert.equal(matches[0]?.reason, 'Fits');
});

test('nothing is returned when the AI finds nothing that fits', async () => {
  assert.deepEqual(await searchLinks(fakeAi(() => ({ matches: [] })), links, 'pdf'), []);
});

test('searches by words when the AI fails or has no key', async () => {
  const broken = fakeAi(() => {
    throw new AiError('down');
  });
  assert.deepEqual(ids(await searchLinks(broken, links, 'pdf invoice')), [2]);
  assert.deepEqual(ids(await searchLinks(null, links, 'pdf invoice')), [2]);
});

test('the word search uses every name for the work, best match first', () => {
  assert.deepEqual(ids(searchByWords(links, 'kanban board, drag-and-drop task board')), [1, 3]);
  assert.deepEqual(ids(searchByWords(links, 'kanban boards')), [3]);
});

test('the word search copes with a loose list of words', () => {
  const auth = link(4, 'd/auth', 'Authentication library that adds login to a TypeScript app.');
  const query = 'login authentication email Google OAuth Next.js';
  assert.deepEqual(ids(searchByWords([...links, auth], query)), [4]);
});

test('the word search sees through word endings', () => {
  const pdf = link(5, 'e/pdf', 'A library for generating PDFs from JSON templates.');
  const query = 'generate invoice PDF, PDF generation library, HTML to PDF, download document as PDF';
  assert.deepEqual(ids(searchByWords([links[0]!, pdf], query)), [5]);
});

test('the word search returns nothing when nothing fits', () => {
  assert.deepEqual(searchByWords(links, 'user login with OAuth, authentication'), []);
  assert.deepEqual(searchByWords(links, 'add a new feature to the app'), []);
});
