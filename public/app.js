const form = document.querySelector('#save');
const input = document.querySelector('#url');
const message = document.querySelector('#message');
const list = document.querySelector('#links');
const empty = document.querySelector('#empty');

let links = [];
let newId = null;
let timer;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!input.value.trim()) return input.focus();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const { link, created } = await post('api/links', { url: input.value });
    input.value = '';
    newId = created ? link.id : null;
    say(created ? 'Saved.' : 'You already saved this link.');
    await refresh();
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
      show();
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
  list.replaceChildren(...links.map(item));
  newId = null;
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

  if (link.status === 'ready') {
    row.append(element('p', '', link.description));
  } else if (link.status === 'pending') {
    row.append(element('p', 'state', 'Writing a description…'));
  } else {
    const state = element('p', 'state', `No description. ${link.error} `);
    const retry = element('button', '', 'Try again');
    retry.type = 'button';
    retry.addEventListener('click', async () => {
      retry.disabled = true;
      try {
        await post(`api/links/${link.id}/retry`, {});
      } catch (error) {
        say(error.message, true);
      }
      await refresh();
      retry.disabled = false;
    });
    state.append(retry);
    row.append(state);
  }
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

async function post(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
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
