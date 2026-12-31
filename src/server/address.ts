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

/** A . or .. between slashes, also written %2e. */
const DOT_SEGMENT = /(?:^|[\\/])(?:\.|%2e){1,2}(?=[\\/]|$)/i;

/** The path without its . and .. steps, as a browser (and Angular) reads it: /cart/../p/x is /p/x. */
function withoutDots(path: string): string {
  return DOT_SEGMENT.test(path) ? new URL('http://store' + path.replace(/[?#]/g, encodeURIComponent)).pathname : path;
}

/**
 * A request's address (path and query) as the store can read it: one slash at its start, and every % readable. Angular
 * and its router read . and .. steps away, so the server would take /cart/%2e%2e/p/x for the cart; and they throw for
 * others (//, //[, /c/100%, a link cut in the middle of an encoded letter), which answered as if the whole store were
 * down; server.ts redirects them here, to the page or its 404. The result never starts with two slashes (or a
 * backslash), so the redirect stays on this store.
 */
export function readableAddress(url: string): string {
  if (!url.startsWith('/')) return url;
  const at = url.indexOf('?');
  const path = withoutDots(at < 0 ? url : url.slice(0, at)).replace(/^[\\/]+/, '/');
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
