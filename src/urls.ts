export type LinkKind = 'github' | 'youtube' | 'web';

export interface LinkAddress {
  url: string;
  /** Identifies the page, so the same link written in two ways is saved once. */
  key: string;
  kind: LinkKind;
}

/** First path segments on github.com that are GitHub's own pages, not repo owners. */
const githubPages = new Set([
  'about', 'apps', 'collections', 'customer-stories', 'enterprise', 'explore', 'features', 'login',
  'marketplace', 'orgs', 'pricing', 'resources', 'search', 'settings', 'sponsors', 'stars', 'topics',
  'trending', 'users',
]);

const trackingParameter = /^(utm_.+|fbclid|gclid|mc_cid|mc_eid|igshid)$/i;

/** Returns null when the text isn't a valid web address. */
export function parseLink(text: string): LinkAddress | null {
  const input = text.trim();
  if (!input || /\s/.test(input)) return null;

  const hasScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(input);
  let url: URL;
  try {
    url = new URL(hasScheme ? input : `https://${input}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes('.') && !(hasScheme && url.port) && url.hostname !== 'localhost') {
    return null;
  }

  const repo = githubRepo(url);
  if (repo) return { url: url.href, key: `github:${repo.toLowerCase()}`, kind: 'github' };

  const video = youtubeVideo(url);
  if (video) return { url: url.href, key: `youtube:${video}`, kind: 'youtube' };

  return { url: url.href, key: pageKey(url), kind: 'web' };
}

/** "owner/name" when the link opens a repo's front page. Deeper links are saved as normal pages. */
export function githubRepo(url: URL): string | null {
  if (host(url) !== 'github.com') return null;
  const [owner, name, ...rest] = url.pathname.split('/').filter(Boolean);
  if (!owner || !name || rest.length > 0 || githubPages.has(owner.toLowerCase())) return null;
  return `${owner}/${name.replace(/\.git$/i, '')}`;
}

export function youtubeVideo(url: URL): string | null {
  const segments = url.pathname.split('/').filter(Boolean);
  let id: string | null | undefined;
  if (host(url) === 'youtu.be') id = segments[0];
  else if (['youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host(url))) {
    if (segments[0] === 'watch') id = url.searchParams.get('v');
    else if (['shorts', 'live', 'embed'].includes(segments[0] ?? '')) id = segments[1];
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

function host(url: URL) {
  return url.hostname.replace(/^www\./, '');
}

function pageKey(url: URL) {
  const parameters = [...url.searchParams].filter(([name]) => !trackingParameter.test(name));
  const query = new URLSearchParams(parameters).toString();
  // Some web apps keep the page in the fragment (#/page), everywhere else it's a scroll position.
  const fragment = /^#[/!]/.test(url.hash) ? url.hash : '';
  const port = url.port ? `:${url.port}` : '';
  return `web:${host(url)}${port}${url.pathname.replace(/\/+$/, '')}${query && `?${query}`}${fragment}`;
}
