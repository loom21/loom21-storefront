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
    // Built here, not by marked's own renderer, which writes the alt text into its attribute unescaped (a " in it would
    // add attributes).
    image({ href, title, text }) {
      if (!isSafeImageUrl(href)) return escapeHtml(text);
      const titled = title ? ` title="${escapeHtml(title)}"` : '';
      return `<img src="${escapeHtml(href.trim())}" alt="${escapeHtml(text)}"${titled}>`;
    },
  },
});

/**
 * A journal post's Markdown: the same rules, and each image becomes a figure with its alt text as the caption. Spans
 * (shown as blocks by the stylesheet), because marked puts images inside a <p>, where <figure> isn't allowed.
 */
const figures = new Marked({
  gfm: true,
  breaks: true,
  renderer: {
    html({ text }) {
      return escapeHtml(text);
    },
    image({ href, text }) {
      if (!isSafeImageUrl(href)) return escapeHtml(text);
      const alt = escapeHtml(text);
      const caption = text.trim() ? `<span class="figure__caption">${alt}</span>` : '';
      return `<span class="figure"><img src="${escapeHtml(href.trim())}" alt="${alt}" loading="lazy" decoding="async">${caption}</span>`;
    },
  },
});

export type MarkdownStyle = 'plain' | 'figures';

/** Markdown → HTML for a product's description or a store page; 'figures' for a journal post and a gallery store's pages. */
export function renderMarkdown(text: string | null | undefined, style: MarkdownStyle = 'plain'): string {
  if (!text) return '';
  return (style === 'figures' ? figures : markdown).parse(text, { async: false }) as string;
}

/**
 * `<div [innerHTML]="text | markdown">`, or `text | markdown: 'figures'` for a journal post. Two layers: marked escapes
 * raw HTML, and Angular's sanitiser (on the server and in the browser) removes anything unsafe that's left, like
 * javascript: links. Never bypass the sanitiser here.
 */
@Pipe({ name: 'markdown' })
export class MarkdownPipe implements PipeTransform {
  transform(text: string | null | undefined, style: MarkdownStyle = 'plain'): string {
    return renderMarkdown(text, style);
  }
}
