import { APIRequestContext, Browser, Page, expect, test } from '@playwright/test';

// The journal (/journal, /journal/:slug, /journal/rss.xml). The artist's store (gallery theme, 4103) always has one:
// 14 published posts and a draft (e2e/mock-api.mjs). The bee shop (default theme, 4100) has two posts once the test
// turns its journal on; the Bulgarian bee shop (4101) has the page cache on.
const MOCK = 'http://localhost:5179';
const GALLERY = 'http://localhost:4103';
const DEFAULT = 'http://localhost:4100';
const BG = 'http://localhost:4101';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });

/** The page as the server sent it: no JavaScript runs, so what's there is what search engines and link previews see. */
async function serverPage(browser: Browser, url: string): Promise<Page> {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

const jsonLd = async (page: Page) => JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? 'null');
const meta = (page: Page, property: string) => page.locator(`meta[property="${property}"]`).getAttribute('content');

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

test.describe('journal, gallery theme', () => {
  test('the header links the journal after the collections, in the HTML from the server', async ({ browser }) => {
    const page = await serverPage(browser, `${GALLERY}/`);
    const nav = page.getByTestId('gallery-header').locator('.gheader__nav').first();
    await expect(nav.getByRole('link').last()).toHaveText('Journal');
    await expect(nav.getByTestId('journal-link')).toHaveAttribute('href', '/journal');
  });

  test('the list: the newest post across the width, then the grid, and a second page', async ({ page }) => {
    const response = await page.goto(`${GALLERY}/journal`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Journal | Rosha');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Journal');
    const featured = page.getByTestId('journal-featured');
    await expect(featured).toContainText('Toned cyanotypes');
    await expect(featured).toContainText('Turmeric, paprika and coffee turn the blue into warm browns.');
    await expect(featured).toContainText('20 November 2026');
    await expect(featured).toHaveAttribute('href', '/journal/toned-cyanotypes');
    await expect(page.getByTestId('journal-card')).toHaveCount(11);
    await expect(page.getByTestId('journal-card').first()).toContainText('Botanical wishlist at One Gallery');
    await expect(page.getByTestId('journal-card').first().locator('img')).toHaveCount(0); // that post has no cover
    await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('href', `${GALLERY}/journal/rss.xml`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${GALLERY}/journal`);

    const pager = page.getByTestId('journal-pager');
    await expect(pager).toContainText('Page 1 of 2');
    await pager.getByRole('link', { name: /Next/ }).click();
    await expect(page).toHaveURL(`${GALLERY}/journal?page=2`);
    await expect(page.getByTestId('journal-featured')).toHaveCount(0);
    await expect(page.getByTestId('journal-card')).toHaveCount(2);
    await expect(page.getByTestId('journal-card').last()).toContainText('Studio notes 12');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${GALLERY}/journal?page=2`);
  });

  test('a page past the end is a 404', async ({ request }) => {
    expect((await request.get(`${GALLERY}/journal?page=3`)).status()).toBe(404);
  });

  test('a post: cover, title, captioned images, works in it, older post, share links, from the server', async ({ browser }) => {
    const page = await serverPage(browser, `${GALLERY}/journal/toned-cyanotypes`);
    const post = page.getByTestId('post');
    await expect(post.getByRole('heading', { level: 1 })).toHaveText('Toned cyanotypes');
    await expect(page.getByTestId('post-date')).toHaveText('20 November 2026');
    await expect(page.getByTestId('post-date')).toHaveAttribute('datetime', '2026-11-20T09:00:00Z');
    await expect(post.locator('.post__cover img')).toHaveAttribute('src', /\/img\/post-toned-cyanotypes\//);

    const body = page.getByTestId('post-body');
    await expect(body.locator('strong')).toHaveText('Toning');
    await expect(body.locator('.figure img')).toHaveAttribute('alt', 'Turmeric, paprika and coffee');
    await expect(body.locator('.figure__caption')).toHaveText('Turmeric, paprika and coffee');
    // The merchant's HTML is text, never markup.
    await expect(body).toContainText('<script>alert(1)</script>');
    await expect(body.locator('script')).toHaveCount(0);

    const works = page.getByTestId('works');
    await expect(works.getByRole('heading')).toHaveText('Works in this post');
    await expect(works.getByTestId('tile')).toHaveCount(3);
    await expect(works.getByTestId('tile').first()).toHaveAttribute('href', '/p/octopus');

    // The newest post: an older one, no newer one.
    await expect(page.getByTestId('post-previous')).toHaveAttribute('href', '/journal/one-gallery-show');
    await expect(page.getByTestId('post-previous')).toContainText('Botanical wishlist at One Gallery');
    await expect(page.getByTestId('post-next')).toHaveCount(0);

    const url = `${GALLERY}/journal/toned-cyanotypes`;
    await expect(page.getByTestId('share-facebook')).toHaveAttribute(
      'href',
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    );
    const pinterest = new URL((await page.getByTestId('share-pinterest').getAttribute('href'))!);
    expect(pinterest.origin + pinterest.pathname).toBe('https://www.pinterest.com/pin/create/button/');
    expect(pinterest.searchParams.get('url')).toBe(url);
    expect(pinterest.searchParams.get('media')).toMatch(/\/img\/post-toned-cyanotypes\//);
    expect(pinterest.searchParams.get('description')).toBe('Toned cyanotypes');
    await expect(page.getByTestId('share-facebook')).toHaveAttribute('rel', 'noopener noreferrer');
    // Without JavaScript, "Copy link" is the post's own address.
    await expect(page.getByTestId('share-copy')).toHaveAttribute('href', url);
  });

  test('a post: Article JSON-LD, og:type article, its dates, canonical and the feed', async ({ page }) => {
    await page.goto(`${GALLERY}/journal/toned-cyanotypes`);
    await expect(page).toHaveTitle('Toned cyanotypes | Rosha');
    expect(await meta(page, 'og:type')).toBe('article');
    expect(await meta(page, 'og:image')).toMatch(/\/img\/post-toned-cyanotypes\/.*\.svg$/);
    expect(await meta(page, 'article:published_time')).toBe('2026-11-20T09:00:00Z');
    expect(await meta(page, 'article:modified_time')).toBe('2026-11-21T09:00:00Z');
    expect(await page.locator('meta[name="description"]').getAttribute('content')).toBe(
      'Turmeric, paprika and coffee turn the blue into warm browns.',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${GALLERY}/journal/toned-cyanotypes`);
    await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute('title', 'Rosha: Journal');

    const [article, crumbs] = await jsonLd(page);
    expect(article).toMatchObject({
      '@type': 'Article',
      headline: 'Toned cyanotypes',
      datePublished: '2026-11-20T09:00:00Z',
      dateModified: '2026-11-21T09:00:00Z',
      author: { '@type': 'Organization', name: 'Rosha' },
      publisher: { '@type': 'Organization', name: 'Rosha' },
      mainEntityOfPage: { '@id': `${GALLERY}/journal/toned-cyanotypes` },
    });
    expect(article.image[0]).toMatch(/\/img\/post-toned-cyanotypes\//);
    expect(crumbs.itemListElement.map((c: { name: string }) => c.name)).toEqual(['Rosha', 'Journal', 'Toned cyanotypes']);

    // Leaving the journal takes the feed and the article tags along.
    await page.getByTestId('works').getByTestId('tile').first().click();
    await expect(page).toHaveURL(/\/p\/octopus$/);
    await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveCount(0);
    await expect(page.locator('meta[property="article:published_time"]')).toHaveCount(0);
  });

  test('previous and next go through the posts in the app', async ({ page }) => {
    await page.goto(`${GALLERY}/journal/toned-cyanotypes`);
    await page.getByTestId('post-previous').click();
    await expect(page).toHaveURL(`${GALLERY}/journal/one-gallery-show`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Botanical wishlist at One Gallery');
    await expect(page.locator('.post__cover')).toHaveCount(0);
    await expect(page.getByTestId('works')).toHaveCount(0);
    await expect(page.getByTestId('post-next')).toHaveAttribute('href', '/journal/toned-cyanotypes');
    await expect(page.getByTestId('post-previous')).toHaveAttribute('href', '/journal/studio-notes-1');
    await expect(page).toHaveTitle('Botanical wishlist at One Gallery | Rosha');
  });

  test('"Copy link" copies the address once the page has loaded', async ({ browser }) => {
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await context.newPage();
    await page.goto(`${GALLERY}/journal/toned-cyanotypes`);
    await page.waitForLoadState('networkidle');
    await page.getByTestId('share-copy').click();
    await expect(page.getByRole('status').filter({ hasText: 'Link copied' })).toBeVisible();
    await expect(page).toHaveURL(`${GALLERY}/journal/toned-cyanotypes`);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${GALLERY}/journal/toned-cyanotypes`);
    await context.close();
  });

  test('the journal loads nothing from other sites', async ({ page }) => {
    const urls: string[] = [];
    page.on('request', r => urls.push(r.url()));
    for (const path of ['/journal', '/journal/toned-cyanotypes']) {
      await page.goto(`${GALLERY}${path}`);
      await page.waitForLoadState('networkidle');
    }
    expect(urls.filter(u => !u.startsWith(GALLERY) && !u.startsWith(MOCK))).toEqual([]);
  });

  test('a draft, or a post that does not exist, is a 404 that is never indexed', async ({ request, page }) => {
    expect((await request.get(`${GALLERY}/journal/draft-wreaths`)).status()).toBe(404);
    const response = await page.goto(`${GALLERY}/journal/no-such-post`);
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('not-found')).toBeVisible();
    expect(await page.locator('meta[name="robots"]').getAttribute('content')).toBe('noindex');
  });

  test('the RSS feed: the newest posts, with links on the store, without the draft', async ({ request }) => {
    const response = await request.get(`${GALLERY}/journal/rss.xml`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/rss+xml');
    expect(response.headers()['cache-control']).toBe('public, max-age=600');
    const xml = await response.text();
    expect(xml).toContain('<title>Rosha: Journal</title>');
    expect(xml).toContain(`<link>${GALLERY}/journal</link>`);
    expect(xml.match(/<item>/g)).toHaveLength(14);
    expect(xml.indexOf('Toned cyanotypes')).toBeLessThan(xml.indexOf('Botanical wishlist'));
    expect(xml).toContain(`<guid isPermaLink="true">${GALLERY}/journal/toned-cyanotypes</guid>`);
    expect(xml).toContain('<pubDate>Fri, 20 Nov 2026 09:00:00 GMT</pubDate>');
    expect(xml).not.toContain('draft-wreaths');
  });

  test('the sitemap lists the journal and its posts, not the draft or another language', async ({ request }) => {
    const xml = await (await request.get(`${GALLERY}/sitemap.xml`)).text();
    expect(xml).toContain(`<loc>${GALLERY}/journal</loc><lastmod>2026-11-21</lastmod>`);
    expect(xml).toContain(`<loc>${GALLERY}/journal/toned-cyanotypes</loc><lastmod>2026-11-21</lastmod>`);
    expect(xml).toContain(`<loc>${GALLERY}/journal/studio-notes-12</loc>`);
    expect(xml).not.toContain('draft-wreaths');
    expect(xml).not.toContain('tonirani-cianotipii');
  });
});

test.describe('journal, default theme', () => {
  test('no posts: no link, the journal is a 404 and not in the sitemap', async ({ page, request }) => {
    await page.goto(`${DEFAULT}/`);
    await expect(page.getByTestId('cart-link')).toBeVisible();
    await expect(page.getByTestId('journal-link')).toHaveCount(0);
    expect((await request.get(`${DEFAULT}/journal`)).status()).toBe(404);
    expect((await request.get(`${DEFAULT}/journal/spring-harvest`)).status()).toBe(404);
    expect(await (await request.get(`${DEFAULT}/sitemap.xml`)).text()).not.toContain('/journal');
  });

  test('with posts: a header link, a plain list and a plain post with its works', async ({ page, request }) => {
    await config(request, { journal: true });
    await page.goto(`${DEFAULT}/`);
    await page.getByTestId('journal-link').click();
    await expect(page).toHaveURL(`${DEFAULT}/journal`);
    await expect(page.getByTestId('journal')).toBeVisible();
    await expect(page.getByTestId('journal-featured')).toHaveCount(0);
    await expect(page.getByTestId('journal-card')).toHaveCount(2);
    await expect(page.getByTestId('journal-pager')).toHaveCount(0);

    await page.getByRole('link', { name: 'Spring harvest' }).click();
    await expect(page).toHaveURL(`${DEFAULT}/journal/spring-harvest`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Spring harvest');
    await expect(page.getByTestId('post')).not.toHaveClass(/gpost/);
    await expect(page.getByTestId('post-body').locator('strong')).toHaveText('acacia');
    await expect(page.getByTestId('works').locator('a.card')).toHaveAttribute('href', '/p/raw-honey');
    await expect(page.getByTestId('post-previous')).toHaveAttribute('href', '/journal/swarm-season');
    await expect(page.getByTestId('share')).toBeVisible();
    expect(await meta(page, 'og:type')).toBe('article');
  });

  test('the Bulgarian store: its words, and journal pages in the page cache', async ({ request }) => {
    await config(request, { journal: true });
    const first = await request.get(`${BG}/journal`);
    expect(first.status()).toBe(200);
    const html = await first.text();
    expect(html).toContain('Дневник');
    const second = await request.get(`${BG}/journal`);
    expect(second.headers()['x-cache']).toBe('HIT');
    const rss = await (await request.get(`${BG}/journal/rss.xml`)).text();
    expect(rss).toContain('<language>bg</language>');
    expect(rss).toContain(`<link>${BG}/journal/spring-harvest</link>`);
  });
});
