/** Text whose every % starts a readable escape: a stray one (100%) is written %25, and all of them when that isn't enough. */
function decodable(text: string): string {
  for (const candidate of [text, text.replace(/%(?![0-9a-f]{2})/gi, '%25')])
    try {
      decodeURIComponent(candidate);
      return candidate;
    } catch {
      // Not UTF-8, or a % on its own: the next one.
    }
  return text.replace(/%/g, '%25');
}

/**
 * A request's address (path and query) as the store can read it: one slash at its start, and every % readable. Angular
 * and its router throw for others (//, //[, /c/100%, a link cut in the middle of an encoded letter), which answered as if
 * the whole store were down; server.ts redirects them here, to the page or its 404. The result never starts with two
 * slashes (or a backslash), so the redirect stays on this store.
 */
export function readableAddress(url: string): string {
  if (!url.startsWith('/')) return url;
  const at = url.indexOf('?');
  const path = (at < 0 ? url : url.slice(0, at)).replace(/^[\\/]+/, '/');
  const query = at < 0 ? '' : url.slice(at + 1);
  return (
    path.split('/').map(decodable).join('/') +
    (at < 0
      ? ''
      : `?${query
          .split(/([&=])/)
          .map(decodable)
          .join('')}`)
  );
}
