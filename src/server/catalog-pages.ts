import { CachedPage, HtmlCache } from './html-cache';
import { BusyError, SharedRenders } from './page-renders';

/** A page Angular made. `refused`: loom21 turned the whole store away (disabled, its key revoked), not just this request. */
export interface RenderedPage extends CachedPage {
  refused?: boolean;
  /** Angular gave its empty client-side page instead of rendering this one: never kept for others. */
  shell?: boolean;
  /** Whether the store is a demo wasn't known (server/demo.ts): good for who asked, never kept for others. */
  demoUnknown?: boolean;
}

/** What a render gave; `page` is null when Angular has no answer for the request. */
export interface Rendered {
  page: RenderedPage | null;
}

export interface CatalogPageLimits {
  /** With an older copy at hand, a visitor waits this long for the new page, then gets the copy. */
  oldCopyAfterMs: number;
  /** How often a visitor waits for another request's render when those fail. */
  tries: number;
  /** No further try after this. */
  triesMs: number;
}

export const CATALOG_PAGE_LIMITS: CatalogPageLimits = { oldCopyAfterMs: 2_000, tries: 3, triesMs: 5_000 };

/** The page, or its 404, or a redirect: good for everyone who asked, not only for the visitor it was made for. */
const isAnswer = ({ page }: Rendered) => !page || !!page.refused || (!page.shell && (page.status < 400 || page.status === 404));

/**
 * The cached pages: from the cache, else made once for everyone asking at the same time. When a new one can't be made
 * (too many pages are waiting, loom21 doesn't answer) or takes long, a copy up to a few minutes old is shown instead.
 */
export class CatalogPages {
  private readonly shared = new SharedRenders<Rendered | null>();

  constructor(
    private readonly cache: HtmlCache,
    private readonly limits: CatalogPageLimits = CATALOG_PAGE_LIMITS,
  ) {}

  /** `make` renders the page; it gets whether anyone still waits for it. Null when nobody did. */
  async get(
    store: string,
    url: string,
    wanted: () => boolean,
    make: (wanted: () => boolean) => Promise<Rendered | null>,
  ): Promise<{ rendered: Rendered | null; from: 'HIT' | 'STALE' | null }> {
    const started = Date.now();
    for (let tried = 1; ; tried++) {
      const cached = this.cache.get(store, url);
      if (cached) return { rendered: { page: cached }, from: 'HIT' };
      const old = this.cache.old(store, url);

      // The next visitors need the new page, so with an old copy it is made even when this visitor has their answer.
      const { result, joined } = this.shared.get(`${store}|${url}`, old ? () => true : wanted, async anyoneWants => {
        const made = await make(anyoneWants);
        if (made) this.keep(store, url, made);
        return made;
      });
      let made: Rendered | null | 'slow';
      try {
        made = old ? await within(result, this.limits.oldCopyAfterMs) : await result;
      } catch (error) {
        if (!old) throw error;
        if (!(error instanceof BusyError)) console.error('Loom21 storefront: showing an older copy,', error);
        return { rendered: { page: old }, from: 'STALE' };
      }
      if (made !== 'slow' && (!made || isAnswer(made))) return { rendered: made, from: null };
      if (old) return { rendered: { page: old }, from: 'STALE' };
      // An error may be about the visitor it was made for (the API's limit per IP). So whoever waited for it asks again,
      // together: one of them makes the page for the rest.
      if (!joined || tried >= this.limits.tries || Date.now() - started > this.limits.triesMs)
        return { rendered: made as Rendered, from: null };
    }
  }

  private keep(store: string, url: string, made: Rendered): void {
    if (!made.page || !isAnswer(made)) return;
    if (made.page.refused) this.cache.forgetStore(store);
    else if (made.page.status === 200) {
      if (!made.page.demoUnknown) this.cache.set(store, url, made.page);
    }
    // Gone, or moved: its old copy must not come back.
    else this.cache.forget(store, url);
  }
}

async function within<T>(result: Promise<T>, ms: number): Promise<T | 'slow'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([result, new Promise<'slow'>(resolve => (timer = setTimeout(() => resolve('slow'), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}
