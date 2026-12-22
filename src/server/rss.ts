import type { Paged, PostSummary, Store } from '../app/core/api/types';
import bg from '../app/core/i18n/bg.json';
import en from '../app/core/i18n/en.json';
import { CACHE_MS, Fetch, apiGetter, xmlEscape } from './sitemap';
import type { ResolvedTenant } from './tenant-resolver';

/** How many posts the feed carries. */
export const RSS_ITEMS = 20;

type FeedStore = Pick<Store, 'name' | 'language' | 'seoDescription'>;

/** RFC 822 for <pubDate>: "Fri, 27 Nov 2026 10:00:00 GMT". An unreadable date gives "". */
export function rfc822(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toUTCString();
}

/** The journal's RSS 2.0 feed: the newest posts, each linking to /journal/{slug} on the store's own address. */
export function rssXml(baseUrl: string, store: FeedStore, posts: PostSummary[]): string {
  const texts = store.language === 'bg' ? bg : en;
  const title = texts['journal.feedTitle'].replace('{store}', () => store.name);
  const journal = `${baseUrl}/journal`;
  const items = posts
    .map(p => {
      const link = `${journal}/${encodeURIComponent(p.slug)}`;
      const pubDate = rfc822(p.publishedAt);
      return [
        '    <item>',
        `      <title>${xmlEscape(p.title)}</title>`,
        `      <link>${xmlEscape(link)}</link>`,
        `      <guid isPermaLink="true">${xmlEscape(link)}</guid>`,
        pubDate ? `      <pubDate>${pubDate}</pubDate>` : '',
        p.excerpt ? `      <description>${xmlEscape(p.excerpt)}</description>` : '',
        p.cover ? `      <enclosure url="${xmlEscape(p.cover.large)}" length="0" type="${imageType(p.cover.large)}"/>` : '',
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
  const updated = posts.length ? rfc822(posts[0].publishedAt) : '';
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${xmlEscape(title)}</title>`,
    `    <link>${xmlEscape(journal)}</link>`,
    `    <description>${xmlEscape(store.seoDescription || title)}</description>`,
    `    <language>${xmlEscape(store.language)}</language>`,
    `    <atom:link href="${xmlEscape(`${journal}/rss.xml`)}" rel="self" type="application/rss+xml"/>`,
    updated ? `    <lastBuildDate>${updated}</lastBuildDate>` : '',
    items,
    '  </channel>',
    '</rss>',
    '',
  ]
    .filter(line => line !== '')
    .join('\n')
    .concat('\n');
}

/** A cover's media type from its file name (the API serves .webp). */
function imageType(url: string): string {
  const ext = /\.(\w+)(?:[?#]|$)/.exec(url)?.[1]?.toLowerCase();
  return ext === 'png' ? 'image/png' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'svg' ? 'image/svg+xml' : 'image/webp';
}

/** /journal/rss.xml per store, from GET /store and GET /posts, cached for 10 minutes like the sitemap. */
export class RssBuilder {
  private readonly cache = new Map<string, { xml: string; until: number }>();

  constructor(
    private readonly fetchFn: Fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async build(resolved: ResolvedTenant): Promise<string> {
    const { tenant } = resolved;
    // Per store and address: one storefront on two hosts (its subdomain and a custom domain) lists each host's own URLs.
    const key = `${tenant.id}|${tenant.baseUrl}`;
    const hit = this.cache.get(key);
    if (hit && hit.until > this.now()) return hit.xml;

    const get = apiGetter(resolved, this.fetchFn);
    const [store, posts] = await Promise.all([get<FeedStore>('/store'), get<Paged<PostSummary>>(`/posts?pageSize=${RSS_ITEMS}`)]);
    const xml = rssXml(tenant.baseUrl, store, posts.items.slice(0, RSS_ITEMS));
    this.cache.set(key, { xml, until: this.now() + CACHE_MS });
    return xml;
  }
}
