import { Pipe, PipeTransform } from '@angular/core';
import { Marked } from 'marked';

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** An image the page may load: https: or relative to the store (not protocol-relative //host, data: or http:). */
export function isSafeImageUrl(href: string | null | undefined): boolean {
  const url = (href ?? '').trim();
  if (!url) return false;
  if (/^https:\/\//i.test(url)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[\\/]{2}/.test(url);
}

/**
 * Markdown the merchant wrote: raw HTML in it is shown as text, never as markup. Images load only from https: or
 * the store itself; any other image shows its alt text instead.
 */
const markdown = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    image({ href, text }) {
      return isSafeImageUrl(href) ? false : escapeHtml(text);
    },
  },
});

/** Markdown → HTML for a product's description or a store page. */
export function renderMarkdown(text: string | null | undefined): string {
  return text ? (markdown.parse(text, { async: false }) as string) : '';
}

/**
 * `<div [innerHTML]="text | markdown">`. Two layers: marked escapes raw HTML, and Angular's sanitiser (on the server
 * and in the browser) removes anything unsafe that's left, like javascript: links. Never bypass the sanitiser here.
 */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
  transform(text: string | null | undefined): string {
    return renderMarkdown(text);
  }
}
