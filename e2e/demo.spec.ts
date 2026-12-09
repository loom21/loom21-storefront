import { APIRequestContext, Page, expect, test } from '@playwright/test';

// A demo store (loom21 D1/D2): 4107, key l21_pk_live_demo, the market store with isDemo, no page cache, and
// DEMO_SIGNUP_URL set. The banner and noindex on every page, robots.txt and sitemap.xml that keep crawlers out, the cart
// and quick-add working, and the demo dialog instead of a checkout (also for a 409 demo_store from the API). The other
// stores have none of it.
const MOCK = 'http://localhost:5179';
const DEMO = 'http://localhost:4107';
const MARKET = 'http://localhost:4106';
const SIGNUP = 'https://loom21.example/start?from=demo';

const config = (request: APIRequestContext, data: object) => request.post(`${MOCK}/__test/config`, { data });

test.beforeEach(async ({ request, page }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
  await page.setViewportSize({ width: 1280, height: 900 });
});

/** Adds the first product with a quick-add button from the honey collection, and opens the cart. */
async function fillCart(page: Page): Promise<void> {
  await page.goto(`${DEMO}/c/honey`);
  await page.getByTestId('quick-add').first().click();
  await expect(page.getByTestId('toast')).toContainText('Added to your cart');
  await expect(page.getByTestId('cart-count')).toHaveText('1');
  await page.getByTestId('toast-link').click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(page.getByTestId('cart-total')).toBeVisible();
}

test.describe('demo store', () => {
  test('the server renders the banner above the header, with the sign-up link, and noindex,nofollow', async ({ request }) => {
    const response = await request.get(`${DEMO}/`);
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
    const html = await response.text();
    expect(html).toContain('data-testid="demo-banner"');
    expect(html).toContain('Demo store: browse freely, orders are switched off.');
    expect(html).toContain(`href="${SIGNUP.replace('&', '&amp;')}"`);
    expect(html.indexOf('data-testid="demo-banner"')).toBeLessThan(html.indexOf('<app-header'));
    expect(html).toMatch(/<meta name="robots" content="noindex,nofollow">/);
    expect(html).not.toContain('rel="canonical"');
    expect(html).toContain('<script id="l21-demo" type="application/json">');
  });

  test('every page says noindex, client-rendered ones too, and the banner shows on each', async ({ page, request }) => {
    for (const path of ['/', '/c/honey', '/p/raw-honey', '/search?q=honey', '/cart', '/pages/contact']) {
      const response = await request.get(`${DEMO}${path}`);
      expect(response.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
      await page.goto(`${DEMO}${path}`);
      await expect(page.getByTestId('demo-banner'), path).toBeVisible();
      await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', 'noindex,nofollow');
      await expect(page.locator('link[rel="canonical"]'), path).toHaveCount(0);
    }
    // The client-rendered cart has the sign-up link from the page's demo tag.
    await expect(page.getByTestId('demo-signup')).toHaveAttribute('href', SIGNUP);
  });

  test('robots.txt keeps every crawler out, and the sitemap is empty', async ({ request }) => {
    const robots = await (await request.get(`${DEMO}/robots.txt`)).text();
    expect(robots).toBe('User-agent: *\nDisallow: /\n');
    const sitemap = await (await request.get(`${DEMO}/sitemap.xml`)).text();
    expect(sitemap).toContain('<urlset');
    expect(sitemap).not.toContain('<url>');
  });

  test('the banner reads in light and dark: the theme colours, the other way round, at 4.5:1 or more', async ({ page }) => {
    const backgrounds: string[] = [];
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`${DEMO}/`);
      const { bg, fg, ratio } = await page.getByTestId('demo-banner').evaluate(el => {
        const style = getComputedStyle(el);
        const luminance = (colour: string) => {
          const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(n => {
            const c = Number(n) / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [a, b] = [luminance(style.backgroundColor), luminance(style.color)].sort((x, y) => y - x);
        return { bg: style.backgroundColor, fg: style.color, ratio: (a + 0.05) / (b + 0.05) };
      });
      expect(bg, colorScheme).not.toBe('rgba(0, 0, 0, 0)');
      expect(fg, colorScheme).not.toBe(bg);
      expect(ratio, colorScheme).toBeGreaterThanOrEqual(4.5);
      backgrounds.push(bg);
    }
    // The market theme's dark scheme turns it round too.
    expect(backgrounds[0]).not.toBe(backgrounds[1]);
  });

  test('the cart and quick-add work; checkout opens the demo dialog and starts nothing', async ({ page, request }) => {
    await fillCart(page);
    await page.getByTestId('checkout').click();
    const dialog = page.getByTestId('demo-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      'This is a demo store, so orders are switched off. Like what you see? Create your own store in a few minutes.',
    );
    await expect(page.getByTestId('demo-dialog-signup')).toHaveAttribute('href', SIGNUP);
    await expect(page).toHaveURL(/\/cart$/);

    await page.getByTestId('demo-keep-browsing').click();
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId('cart-lines')).toBeVisible();

    // Escape closes it too, and it opens again on the next try.
    await page.getByTestId('checkout').click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    const log = (await (await request.get(`${MOCK}/__test/log`)).json()) as { method: string; path: string }[];
    expect(log.some(r => r.method === 'POST' && r.path.includes('/quotes'))).toBe(true);
    expect(log.some(r => r.method === 'POST' && r.path.includes('/checkouts'))).toBe(false);
  });

  test('opening /checkout directly shows the cart with the demo dialog', async ({ page }) => {
    await fillCart(page);
    await page.goto(`${DEMO}/checkout`);
    await expect(page).toHaveURL(/\/cart$/);
    await expect(page.getByTestId('demo-dialog')).toBeVisible();
  });

  test("a 409 demo_store from the API opens the same dialog, never the API's error", async ({ page, request }) => {
    await config(request, { forms: { contact: true } });
    await page.goto(`${DEMO}/pages/contact`);
    await page.getByTestId('form-name').fill('Maria Petrova');
    await page.getByTestId('form-email').fill('maria@example.com');
    await page.getByTestId('form-message').fill('Is this one still available in May?');
    await page.getByTestId('form-consent').check();
    await page.getByTestId('form-send').click();
    await expect(page.getByTestId('demo-dialog')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('demo_store');
    await expect(page.locator('body')).not.toContainText('Something went wrong');
    const messages = (await (await request.get(`${MOCK}/__test/messages`)).json()) as unknown[];
    expect(messages).toEqual([]);
  });

  test('a store that is not a demo has no banner, no dialog, no demo tag, and its usual robots.txt and sitemap', async ({ request }) => {
    const response = await request.get(`${MARKET}/`);
    expect(response.headers()['x-robots-tag']).toBeUndefined();
    const html = await response.text();
    expect(html).not.toContain('demo-banner');
    expect(html).not.toContain('demo-dialog');
    expect(html).not.toContain('l21-demo');
    expect(html).not.toMatch(/<meta name="robots"/);
    expect(await (await request.get(`${MARKET}/robots.txt`)).text()).toContain('Sitemap: http://localhost:4106/sitemap.xml');
    expect(await (await request.get(`${MARKET}/sitemap.xml`)).text()).toContain('<loc>http://localhost:4106/c/honey</loc>');
  });
});
