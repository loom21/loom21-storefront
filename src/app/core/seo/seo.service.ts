import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { scriptJson } from '../json';
import { DEMO_ROBOTS, StoreConfig } from '../store/store-config';
import { TENANT } from '../tenant/tenant';

/** Markdown or HTML as plain text, for a meta description: no tags, no link targets, no emphasis marks. */
export function plainText(text: string | null | undefined): string {
  return inlineText((text ?? '').replace(/<[^>]*>/g, ' ').replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, ''));
}

/** One line of Markdown (a heading's text) as plain text; "1. Terms" keeps its number, which isn't a list here. */
export function inlineText(text: string): string {
  return text
    .replace(/<[^>]*>/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The longest description a page gives; search engines show about half of it. */
const DESCRIPTION_MAX = 300;

/** Markdown as a meta description: plain text, cut after a whole word with "…" when it is too long. */
export function metaDescription(text: string | null | undefined): string {
  const plain = plainText(text);
  if (plain.length <= DESCRIPTION_MAX) return plain;
  const cut = plain.slice(0, DESCRIPTION_MAX);
  const space = cut.lastIndexOf(' ');
  // One endless "word" has no space to cut at.
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, -1)).replace(/[\s,;:.–—-]+$/, '') + '…';
}

/** A store page's text for its description: without its headings (the title says the first) and pictures. */
export function pageDescription(markdown: string | null | undefined): string {
  return metaDescription((markdown ?? '').replace(/^\s{0,3}#{1,6}\s.*$/gm, '').replace(/!\[[^\]]*\]\([^)]*\)/g, ''));
}

export interface SeoTags {
  title: string;
  description?: string | null;
  /** The page's path, e.g. /p/raw-honey; the canonical URL is the store's base URL plus this. */
  path?: string;
  image?: string | null;
  noindex?: boolean;
  /**
   * A filtered view of `path` (the collection filters, loom21 docs/MARKET_PLAN.md, M4): robots noindex,follow, so its
   * products are still found, with the canonical (and og:url) on `path`, the unfiltered page.
   */
  filtered?: boolean;
  type?: 'website' | 'product' | 'article';
  /** An article's dates (ISO): article:published_time and article:modified_time. */
  published?: string | null;
  modified?: string | null;
  /** The journal's RSS feed, as <link rel="alternate">: the journal pages set it. */
  feed?: { title: string; path: string } | null;
}

/** What an Article's JSON-LD needs from a journal post. */
export interface ArticleData {
  title: string;
  excerpt: string;
  publishedAt: string;
  updatedAt: string;
  /** The cover's large size, or null. */
  image: string | null;
  /** The post's absolute URL. */
  url: string;
  /** The store's name: the author and publisher. */
  storeName: string;
  storeLogo?: string | null;
}

/** schema.org Article for a journal post; the store is its author and publisher. */
export function articleJsonLd(a: ArticleData): object {
  const store = { '@type': 'Organization', name: a.storeName, logo: a.storeLogo || undefined };
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: a.title.slice(0, 110),
    description: metaDescription(a.excerpt) || undefined,
    datePublished: a.publishedAt,
    dateModified: a.updatedAt,
    image: a.image ? [a.image] : undefined,
    author: store,
    publisher: store,
    mainEntityOfPage: { '@type': 'WebPage', '@id': a.url },
    url: a.url,
  };
}

/**
 * A page's title, description, canonical URL, Open Graph tags and JSON-LD. Set while the server renders, so they are
 * in the HTML before any script runs. A theme preview (StoreConfig.preview) is noindex on every page, with no canonical;
 * a demo store (GET /store's isDemo, loom21 D2) noindex,nofollow.
 */
@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);
  private readonly baseUrl = inject(TENANT).baseUrl;
  private readonly config = inject(StoreConfig);

  set(seo: SeoTags): void {
    const demo = this.config.store()?.isDemo === true;
    const tags = demo || this.config.preview() ? { ...seo, noindex: true } : seo;
    this.title.setTitle(tags.title);
    const description = metaDescription(tags.description);
    this.tag('name', 'description', description);
    this.tag('name', 'robots', demo ? DEMO_ROBOTS : tags.noindex ? 'noindex' : tags.filtered ? 'noindex,follow' : null);
    this.tag('property', 'og:title', tags.title);
    this.tag('property', 'og:description', description);
    this.tag('property', 'og:type', tags.type ?? 'website');
    this.tag('property', 'og:image', tags.image ?? null);
    const url = tags.path !== undefined && !tags.noindex ? this.baseUrl + tags.path : null;
    this.tag('property', 'og:url', url);
    const article = tags.type === 'article';
    this.tag('property', 'article:published_time', article ? (tags.published ?? null) : null);
    this.tag('property', 'article:modified_time', article ? (tags.modified ?? null) : null);
    this.canonical(url);
    this.feed(tags.feed ?? null);
    this.setJsonLd(null);
  }

  /** Product, BreadcrumbList… as one <script type="application/ld+json">; null removes it. */
  setJsonLd(data: object | object[] | null): void {
    const head = this.document.head;
    head.querySelector('script[data-l21-ld]')?.remove();
    if (!data) return;
    const script = this.document.createElement('script');
    script.setAttribute('type', 'application/ld+json');
    script.setAttribute('data-l21-ld', '');
    script.textContent = scriptJson(data);
    head.appendChild(script);
  }

  private tag(attr: 'name' | 'property', key: string, content: string | null): void {
    const selector = `${attr}="${key}"`;
    if (content) this.meta.updateTag({ [attr]: key, content }, selector);
    else this.meta.removeTag(selector);
  }

  private canonical(url: string | null): void {
    const head = this.document.head;
    let link = head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!url) {
      link?.remove();
      return;
    }
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'canonical');
      head.appendChild(link);
    }
    link.setAttribute('href', url);
  }

  /** <link rel="alternate" type="application/rss+xml"> on the journal's pages; removed on the others. */
  private feed(feed: { title: string; path: string } | null): void {
    const head = this.document.head;
    let link = head.querySelector<HTMLLinkElement>('link[rel="alternate"][type="application/rss+xml"]');
    if (!feed) {
      link?.remove();
      return;
    }
    if (!link) {
      link = this.document.createElement('link');
      link.setAttribute('rel', 'alternate');
      link.setAttribute('type', 'application/rss+xml');
      head.appendChild(link);
    }
    link.setAttribute('title', feed.title);
    link.setAttribute('href', this.baseUrl + feed.path);
  }
}
