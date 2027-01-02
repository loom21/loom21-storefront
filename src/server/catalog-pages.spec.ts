import { CatalogPages, Rendered } from './catalog-pages';
import { HtmlCache } from './html-cache';
import { BusyError } from './page-renders';

const page = (body: string, status = 200, refused = false): Rendered => ({ page: { status, headers: [], body, refused } });
const yes = () => true;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('CatalogPages', () => {
  let now = 0;
  let cache: HtmlCache;
  let pages: CatalogPages;
  beforeEach(() => {
    now = 0;
    cache = new HtmlCache(30, 100, () => now);
    pages = new CatalogPages(cache, { oldCopyAfterMs: 20, tries: 3, triesMs: 5_000 });
  });
  const body = async (make: () => Promise<Rendered | null>) => {
    const { rendered, from } = await pages.get('s', '/', yes, make);
    return [rendered?.page?.body, from];
  };

  it('makes a page once for everyone, then gives the cached one', async () => {
    let renders = 0;
    const make = async () => {
      renders++;
      await wait(5);
      return page('new');
    };
    expect(await Promise.all([body(make), body(make), body(make)])).toEqual(Array(3).fill(['new', null]));
    expect(await body(make)).toEqual(['new', 'HIT']);
    expect(renders).toBe(1);
  });

  it("a first visitor's failure costs one more render for all the others, not one each", async () => {
    let renders = 0;
    const fails = async () => {
      renders++;
      await wait(5);
      return page('rate limited', 503);
    };
    const works = async () => {
      renders++;
      await wait(5);
      return page('new');
    };
    const [first, ...others] = await Promise.all([body(fails), ...Array.from({ length: 50 }, () => body(works))]);
    expect(first).toEqual(['rate limited', null]);
    expect(others.every(([text]) => text === 'new')).toBe(true);
    expect(renders).toBe(2);
  });

  it("never keeps Angular's empty client-side page, and shows an older copy instead of it", async () => {
    const shell = async (): Promise<Rendered> => ({ page: { status: 200, headers: [], body: 'empty', shell: true } });
    expect(await body(shell)).toEqual(['empty', null]);
    expect(await body(async () => page('real'))).toEqual(['real', null]);
    now = 31_000;
    expect(await body(shell)).toEqual(['real', 'STALE']);
  });

  it('shows a page made while the store could be a demo, but never keeps it for others', async () => {
    const unsure = async (): Promise<Rendered> => ({ page: { status: 200, headers: [], body: 'unsure', demoUnknown: true } });
    expect(await body(unsure)).toEqual(['unsure', null]);
    expect(await body(async () => page('known'))).toEqual(['known', null]);
    expect(await body(unsure)).toEqual(['known', 'HIT']);
  });

  it('gives up after three tries when every render fails', async () => {
    let renders = 0;
    const fails = async () => {
      renders++;
      await wait(5);
      return page('failed', 503);
    };
    const all = await Promise.all(Array.from({ length: 20 }, () => body(fails)));
    expect(all).toEqual(Array(20).fill(['failed', null]));
    expect(renders).toBe(3);
  });

  it('shows an older copy when the new page fails, finds no place or takes long, up to 5 minutes', async () => {
    await body(async () => page('old'));
    now = 31_000;
    expect(await body(async () => page('failed', 503))).toEqual(['old', 'STALE']);
    expect(await body(() => Promise.reject(new BusyError()))).toEqual(['old', 'STALE']);

    // A slow one is made anyway, also when nobody waits for it any more, and is there for the next visitor.
    let stillWanted = false;
    const { from } = await pages.get(
      's',
      '/',
      () => false,
      async wanted => {
        await wait(60);
        stillWanted = wanted();
        return page('new');
      },
    );
    expect(from).toBe('STALE');
    await wait(80);
    expect(stillWanted).toBe(true);
    expect(await body(async () => page('never made'))).toEqual(['new', 'HIT']);

    now += 30_000 + 5 * 60_000;
    await expect(body(() => Promise.reject(new BusyError()))).rejects.toBeInstanceOf(BusyError);
  });

  it('never shows an older copy of a page that is gone, nor of a store that was turned off', async () => {
    await body(async () => page('old'));
    now = 31_000;
    expect(await body(async () => page('not found', 404))).toEqual(['not found', null]);
    expect(await body(async () => page('failed', 503))).toEqual(['failed', null]);

    await body(async () => page('old'));
    await pages.get('s', '/p/a', yes, async () => page('old a'));
    await pages.get('other', '/', yes, async () => page('other'));
    now += 31_000;
    expect(await body(async () => page('unavailable', 503, true))).toEqual(['unavailable', null]);
    expect(cache.old('s', '/p/a')).toBeNull();
    expect(cache.old('other', '/')?.body).toBe('other');
  });
});
