import express from 'express';
import type { ThemeStyles } from '../app/core/tenant/tenant';

/** The build's own files with a content hash in their name (main-W4I3R7Y7.js, styles-UM5SYWYB.css): they never change. */
const HASHED = /-[A-Z0-9]{8}\.(?:js|css)$/;
const FOREVER = 'public, max-age=31536000, immutable';
/** Everything else (favicon, fonts, theme pictures) keeps its name when it changes: a day, then asked again (ETag). */
const A_DAY = 'public, max-age=86400, stale-while-revalidate=604800';

/** How long browsers keep a file: for good when its address changes with its content, else a day. */
export function staticCacheControl(file: string, url: string, themeStyles: ThemeStyles): string {
  return HASHED.test(file) || Object.values(themeStyles).includes(url) ? FOREVER : A_DAY;
}

/** The empty page client-rendered routes start from: Angular reads it itself, and by its own address it has no store. */
export function isAppShell(path: string): boolean {
  try {
    return /(?:^|[\\/])index\.csr\.html$/i.test(decodeURIComponent(path));
  } catch {
    return false;
  }
}

/** The built browser files; anything that isn't one goes on to the pages. */
export function staticFiles(browserDir: string, themeStyles: ThemeStyles): express.RequestHandler {
  const files = express.static(browserDir, {
    index: false,
    redirect: false,
    setHeaders: (res, file) => {
      res.setHeader('Cache-Control', staticCacheControl(file, (res as express.Response).req.originalUrl, themeStyles));
    },
  });
  return (req, res, next) => (isAppShell(req.path) ? next() : files(req, res, next));
}
