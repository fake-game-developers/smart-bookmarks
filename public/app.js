const form = document.querySelector('#save');
const input = document.querySelector('#url');
const category = document.querySelector('#category');
const suggestions = document.querySelector('#categories');
const filter = document.querySelector('#filter');
const message = document.querySelector('#message');
const list = document.querySelector('#links');
const empty = document.querySelector('#empty');

let links = [];
let newId = null;
/** The category on show: null for every link, '' for the links without one. It's kept in the address. */
let shown = new URLSearchParams(location.search).get('category');
category.value = shown ?? '';
let timer;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!input.value.trim()) return input.focus();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const { link, created } = await send('POST', 'api/links', { url: input.value, category: category.value });
    input.value = '';
    newId = created ? link.id : null;
    say(created ? 'Saved.' : `You already saved this link${link.category ? ` in ${link.category}` : ''}.`);
    if (shown !== null && !isIn(link, shown)) choose(link.category ?? '');
    await refresh();
    // Nothing changed for a known link, so the list may still show the previous category.
    if (!created) show();
  } catch (error) {
    say(error.message, true);
  } finally {
    button.disabled = false;
    input.focus();
  }
});

input.addEventListener('input', () => say(''));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});

refresh();

async function refresh() {
  clearTimeout(timer);
  try {
    const response = await fetch('api/links');
    if (!response.ok) throw new Error();
    const latest = await response.json();
    if (JSON.stringify(latest) !== JSON.stringify(links) || latest.length === 0) {
      links = latest;
      // Leaves the list alone while a category is being typed in it.
      if (!list.querySelector('input')) show();
    }
  } catch {
    say("The saved links can't be loaded. Check that the app is running.", true);
  }
  // Keeps looking while descriptions are being written.
  if (links.some((link) => link.status === 'pending') && !document.hidden) {
    timer = setTimeout(refresh, 1500);
  }
}

function show() {
  empty.hidden = links.length > 0;
  showFilter();
  list.replaceChildren(...links.filter((link) => shown === null || isIn(link, shown)).map(item));
  newId = null;
}

function isIn(link, name) {
  return (link.category ?? '').toLowerCase() === name.toLowerCase();
}

function choose(name) {
  shown = name;
  category.value = name ?? '';
  const query = name === null ? '' : `?${new URLSearchParams({ category: name })}`;
  history.replaceState(null, '', location.pathname + query);
}

function showFilter() {
  const names = [...new Set(links.map((link) => link.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  suggestions.replaceChildren(...names.map((name) => Object.assign(element('option'), { value: name })));

  if (shown !== null && links.length > 0 && !links.some((link) => isIn(link, shown))) choose(null);
  const choices = [null, ...names, ...(links.some((link) => !link.category) ? [''] : [])];
  filter.hidden = names.length === 0;
  filter.replaceChildren(
    ...choices.map((name) => {
      const count = name === null ? links.length : links.filter((link) => isIn(link, name)).length;
      const button = element('button', '', name === null ? 'All' : name || 'No category');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(name?.toLowerCase() === shown?.toLowerCase()));
      button.append(' ', element('span', '', String(count)));
      button.addEventListener('click', () => {
        choose(name);
        show();
        filter.querySelector('[aria-pressed="true"]').focus();
      });
      return button;
    }),
  );
}

/** Shows a link's category, and turns into a field to change it. */
function categoryControl(link) {
  const place = element('p', 'category');
  const button = element('button', '', link.category ?? 'Add category');
  button.type = 'button';
  if (link.category) button.setAttribute('aria-label', `Category: ${link.category}. Change`);
  place.append(button);

  button.addEventListener('click', () => {
    const field = element('input');
    Object.assign(field, { value: link.category ?? '', maxLength: 50, autocomplete: 'off', placeholder: 'No category' });
    field.setAttribute('list', 'categories');
    field.setAttribute('aria-label', 'Category');
    place.replaceChildren(field);
    field.select();

    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      try {
        if (save && field.value.trim() !== (link.category ?? '')) {
          await send('PATCH', `api/links/${link.id}`, { category: field.value });
        }
      } catch (error) {
        say(error.message, true);
      }
      place.replaceChildren(button);
      await refresh();
      show();
    };
    field.addEventListener('blur', () => finish(true));
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish(true);
      if (event.key === 'Escape') finish(false);
    });
  });
  return place;
}

function item(link) {
  const { hostname, pathname, search } = new URL(link.url);
  const address = decode(hostname.replace(/^www\./, '') + pathname.replace(/\/$/, '') + search);

  const row = element('li', `${link.kind} ${link.status}${link.id === newId ? ' new' : ''}`);
  const title = element('h2');
  const anchor = element('a', '', link.title ?? address);
  Object.assign(anchor, { href: link.url, target: '_blank', rel: 'noopener noreferrer' });
  title.append(anchor);
  row.append(title);
  if (link.title) row.append(element('p', 'address', address));

  if (link.description) row.append(element('p', '', link.description));
  if (link.status === 'pending') {
    row.append(element('p', 'state', 'Writing a description…'));
  } else if (link.status === 'failed') {
    const known = link.description ? 'Short description only.' : 'No description.';
    const state = element('p', 'state', `${known} ${link.error} `);
    const retry = element('button', '', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', async () => {
      retry.disabled = true;
      try {
        await send('POST', `api/links/${link.id}/retry`, {});
      } catch (error) {
        say(error.message, true);
      }
      await refresh();
      retry.disabled = false;
    });
    state.append(retry);
    row.append(state);
  }
  row.append(categoryControl(link));
  return row;
}

function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function decode(text) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

function say(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

async function send(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("The app can't be reached. Check that it is running.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'Something went wrong. Try again.');
  return result;
}
