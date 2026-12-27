import { parse } from 'node-html-parser';
import type { Link } from './db.ts';
import { githubRepo, youtubeVideo } from './urls.ts';

/** What was found at a link, for the AI to describe. */
export interface Source {
  /** The name given by the site itself, when it's known for certain. */
  title?: string;
  content: string;
}

/** The link can't be read. The message is shown to the user. */
export class UnreadableError extends Error {}

const timeout = 20_000;
const maxBytes = 5_000_000;
/** The start of a long README or article is enough to say what it's about. */
const maxCharacters = 60_000;

const browserHeaders = {
  'user-agent': 'Mozilla/5.0 (compatible; SmartBookmarks/1.0)',
  'accept-language': 'en',
};

export async function readSource(link: Pick<Link, 'url' | 'kind'>, githubToken?: string): Promise<Source> {
  const url = new URL(link.url);
  if (link.kind === 'github') return readRepo(githubRepo(url)!, githubToken);
  if (link.kind === 'youtube') return readVideo(youtubeVideo(url)!);
  return readPage(url.href);
}

async function readRepo(repo: string, token?: string): Promise<Source> {
  const api = (path: string, accept: string) =>
    request(`https://api.github.com/repos/${repo}${path}`, {
      accept,
      'user-agent': 'smart-bookmarks',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    });

  const response = await api('', 'application/vnd.github+json');
  if (response.status === 404) {
    throw new UnreadableError("This repo is private or doesn't exist.");
  }
  if (response.status === 401) throw new UnreadableError('GitHub rejected the GITHUB_TOKEN.');
  if (response.status === 403 || response.status === 429) {
    throw new UnreadableError("GitHub's request limit was reached. Try again in an hour.");
  }
  if (!response.ok) throw new UnreadableError(`GitHub answered with an error (${response.status}).`);
  const details = (await response.json()) as {
    full_name: string;
    description: string | null;
    homepage: string | null;
    language: string | null;
    topics?: string[];
    license: { name: string } | null;
    archived: boolean;
  };

  const readme = await api('/readme', 'application/vnd.github.raw+json');
  return {
    title: details.full_name,
    content: [
      `GitHub repo: ${details.full_name}`,
      `Short description: ${details.description ?? 'none'}`,
      `Website: ${details.homepage || 'none'}`,
      `Main language: ${details.language ?? 'unknown'}`,
      `Topics: ${details.topics?.join(', ') || 'none'}`,
      `License: ${details.license?.name ?? 'none stated'}`,
      `Archived: ${details.archived ? 'yes' : 'no'}`,
      `README:\n${readme.ok ? await readText(readme) : 'none'}`,
    ].join('\n'),
  };
}

async function readVideo(id: string): Promise<Source> {
  const watchUrl = `https://www.youtube.com/watch?v=${id}`;
  const oembed = await request(
    `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`,
  );
  if (!oembed.ok) throw new UnreadableError("This video is private or doesn't exist.");
  const { title, author_name: channel } = (await oembed.json()) as {
    title: string;
    author_name: string;
  };

  // The full description is only in the page's script. SOCS skips the cookie question in the EU.
  const page = await request(watchUrl, { ...browserHeaders, cookie: 'SOCS=CAI' });
  const match = /"shortDescription":("(?:[^"\\]|\\.)*")/.exec(page.ok ? await readText(page, Infinity) : '');
  const description = match ? (JSON.parse(match[1]!) as string) : '';

  return {
    title,
    content: [
      `YouTube video: ${title}`,
      `Channel: ${channel}`,
      `Description by the channel:\n${description || 'none'}`,
    ].join('\n'),
  };
}

async function readPage(url: string): Promise<Source> {
  const response = await request(url, browserHeaders);
  if ([401, 403, 429].includes(response.status)) {
    throw new UnreadableError(`This page needs a sign-in or blocks automatic visits (${response.status}).`);
  }
  if (!response.ok) throw new UnreadableError(`This page answered with an error (${response.status}).`);

  const type = response.headers.get('content-type') ?? '';
  if (!/html|^text\//i.test(type)) {
    await response.body?.cancel();
    throw new UnreadableError("This link isn't a web page that can be read.");
  }
  const text = await readText(response, Infinity);
  if (!/html/i.test(type)) return { content: `Address: ${url}\nText:\n${text.slice(0, maxCharacters)}` };

  const html = parse(text);
  const meta = (name: string) =>
    html.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content') ?? '';
  const pageTitle = meta('og:title') || (html.querySelector('title')?.text ?? '');
  for (const element of html.querySelectorAll('script, style, noscript, svg, template, nav, footer')) {
    element.remove();
  }
  const body = (html.querySelector('body') ?? html).structuredText;
  return {
    content: [
      `Address: ${response.url || url}`,
      `Page title: ${pageTitle.trim() || 'none'}`,
      `Page description: ${meta('og:description') || meta('description') || 'none'}`,
      `Text:\n${body.slice(0, maxCharacters)}`,
    ].join('\n'),
  };
}

async function request(url: string, headers: Record<string, string> = {}) {
  try {
    return await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  } catch (error) {
    throw new UnreadableError("This link couldn't be reached.", { cause: error });
  }
}

/** Reads the body as text, stopping at a size no normal page reaches. */
async function readText(response: Response, characters = maxCharacters) {
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    for await (const chunk of response.body ?? []) {
      bytes += chunk.length;
      text += decoder.decode(chunk, { stream: true });
      if (bytes > maxBytes || text.length > characters) break;
    }
  } catch (error) {
    throw new UnreadableError("This link couldn't be reached.", { cause: error });
  }
  return text.slice(0, characters);
}
