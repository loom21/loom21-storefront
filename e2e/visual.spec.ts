import { Page, expect, test } from '@playwright/test';

/**
 * Pixel checks of the themes (loom21 docs/THEMES_PLAN.md, T1: "the same pixels as today"): home, a collection, a product page,
 * the footer and the empty cart (client-rendered), light and dark, for the default store (4100) and the artist's store
 * in the rosha theme (4103, Nadya's look), plus the plain gallery theme (4104).
 *
 * Opt-in (VISUAL=1), because screenshots differ between operating systems and fonts: record a baseline with
 * `VISUAL=1 npx playwright test e2e/visual.spec.ts --update-snapshots` before a change, then run it again after.
 */
test.skip(!process.env['VISUAL'], 'Visual checks run only with VISUAL=1');

// Grayscale text whatever the machine's ClearType setting: a run from a desktop terminal (ClearType on) and one outside the
// desktop session (font smoothing off, as an agent's or a service's) then draw the same pixels.
test.use({ launchOptions: { args: ['--disable-lcd-text'] } });

const MOCK = 'http://localhost:5179';

// The bee shop's photos come from picsum.photos: a fixed grey picture instead, so the pages don't depend on the network.
const GREY_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGO4c+cOAAWwAtcNC5c+AAAAAElFTkSuQmCC', 'base64');

const stores = [
  { name: 'default', base: 'http://localhost:4100', collection: '/c/honey', product: '/p/raw-honey' },
  { name: 'rosha', base: 'http://localhost:4103', collection: '/c/cyanotypes', product: '/p/pulsatilla-vulgaris' },
  { name: 'gallery', base: 'http://localhost:4104', collection: '/c/cyanotypes', product: '/p/pulsatilla-vulgaris' },
];

async function open(page: Page, url: string): Promise<void> {
  await page.route(/picsum\.photos/, route => route.fulfill({ contentType: 'image/png', body: GREY_PNG }));
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // Lazy images: scroll through the page so each one loads, then back to the top.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await new Promise(r => setTimeout(r, 30));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => Promise.all([...document.images].map(img => img.decode().catch(() => undefined))));
}

// Exact: no pixel may differ, by any amount (Playwright's default threshold would let faint changes through).
const shot = { fullPage: true, animations: 'disabled', caret: 'hide', maxDiffPixels: 0, threshold: 0 } as const;

test.beforeEach(async ({ request }) => {
  await request.post(`${MOCK}/__test/reset`, { data: {} });
});

for (const scheme of ['light', 'dark'] as const) {
  for (const store of stores) {
    test.describe(`${store.name}, ${scheme}`, () => {
      test.use({ colorScheme: scheme, viewport: { width: 1280, height: 900 } });

      test('home', async ({ page }) => {
        await open(page, `${store.base}/`);
        await expect(page).toHaveScreenshot(`${store.name}-${scheme}-home.png`, shot);
      });

      test('collection', async ({ page }) => {
        await open(page, store.base + store.collection);
        await expect(page).toHaveScreenshot(`${store.name}-${scheme}-collection.png`, shot);
      });

      test('product', async ({ page }) => {
        await open(page, store.base + store.product);
        await expect(page).toHaveScreenshot(`${store.name}-${scheme}-product.png`, shot);
      });

      test('search', async ({ page }) => {
        await open(page, `${store.base}/search?q=a`);
        await expect(page).toHaveScreenshot(`${store.name}-${scheme}-search.png`, shot);
      });

      test('footer', async ({ page }) => {
        await open(page, `${store.base}/`);
        const footer = page.locator('app-footer');
        await footer.scrollIntoViewIfNeeded();
        await expect(footer).toHaveScreenshot(`${store.name}-${scheme}-footer.png`, {
          animations: 'disabled',
          maxDiffPixels: 0,
          threshold: 0,
        });
      });

      test('empty cart', async ({ page }) => {
        await open(page, `${store.base}/cart`);
        await expect(page).toHaveScreenshot(`${store.name}-${scheme}-cart.png`, shot);
      });

      test('home on a phone', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, `${store.base}/`);
        await expect(page).toHaveScreenshot(`${store.name}-${scheme}-home-phone.png`, shot);
      });
    });
  }
}
