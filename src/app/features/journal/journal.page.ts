import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap, tap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Paged, PostSummary } from '../../core/api/types';
import { formatDate } from '../../core/format';
import { responseStatus } from '../../core/http-status';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { readPage } from '../catalog/product-list.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { NotFoundPage } from '../not-found/not-found.page';

/** Posts per page: on the gallery's first page, the newest across the full width and 11 in the grid. */
export const JOURNAL_PAGE_SIZE = 12;
/** Where the journal's RSS feed is (src/server.ts). */
export const JOURNAL_FEED = '/journal/rss.xml';

type State = { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'ready'; paged: Paged<PostSummary> };

/**
 * /journal?page=: the store's published posts, newest first, rendered on the server. Gallery theme: the newest post
 * across the full width on the first page, then a grid of three. Default theme: a plain list. A page with no posts
 * (none published yet, or ?page= past the end) is a 404, so search engines never index an empty journal.
 */
@Component({
  selector: 'app-journal-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, NotFoundPage, LoadFailedComponent],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('ready') {
        @let p = s.paged;
        @if (gallery()) {
          <div class="container gpage gjournal" data-testid="journal">
            <header class="title-block title-block--center">
              <h1>{{ 'journal.title' | t }}</h1>
            </header>
            @if (featured(); as f) {
              <a class="jfeature" [class.jfeature--text]="!f.cover" [routerLink]="['/journal', f.slug]" data-testid="journal-featured">
                @if (f.cover) {
                  <div class="jfeature__cover">
                    <img [src]="f.cover.large" alt="" width="1600" height="900" fetchpriority="high" decoding="async" />
                  </div>
                }
                <div class="jfeature__text">
                  <time class="jdate" [attr.datetime]="f.publishedAt">{{ date(f.publishedAt) }}</time>
                  <h2 class="jfeature__title">{{ f.title }}</h2>
                  <p class="jfeature__excerpt">{{ f.excerpt }}</p>
                </div>
              </a>
            }
            @if (grid().length) {
              <div class="jgrid">
                @for (post of grid(); track post.slug; let i = $index) {
                  <!-- A post without a cover is a text-only card: no empty image box. -->
                  <a class="jcard" [class.jcard--text]="!post.cover" [routerLink]="['/journal', post.slug]" data-testid="journal-card">
                    @if (post.cover) {
                      <div class="jcard__cover">
                        <img
                          [src]="post.cover.normal"
                          alt=""
                          width="600"
                          height="400"
                          [attr.loading]="i < 3 && !featured() ? 'eager' : 'lazy'"
                          decoding="async"
                        />
                      </div>
                    }
                    <time class="jdate" [attr.datetime]="post.publishedAt">{{ date(post.publishedAt) }}</time>
                    <h2 class="jcard__title">{{ post.title }}</h2>
                    <p class="jcard__excerpt">{{ post.excerpt }}</p>
                  </a>
                }
              </div>
            }
          </div>
        } @else {
          <div class="container section journal" data-testid="journal">
            <nav class="crumbs" [attr.aria-label]="'nav.breadcrumb' | t">
              <a routerLink="/">{{ 'nav.home' | t }}</a> / <span aria-current="page">{{ 'journal.title' | t }}</span>
            </nav>
            <h1>{{ 'journal.title' | t }}</h1>
            <ul class="jlist">
              @for (post of p.items; track post.slug) {
                <li class="jitem" data-testid="journal-card">
                  @if (post.cover) {
                    <a class="jitem__cover" [routerLink]="['/journal', post.slug]" tabindex="-1" aria-hidden="true">
                      <img [src]="post.cover.thumb" alt="" width="160" height="107" loading="lazy" decoding="async" />
                    </a>
                  }
                  <div>
                    <h2 class="jitem__title">
                      <a [routerLink]="['/journal', post.slug]">{{ post.title }}</a>
                    </h2>
                    <time class="muted jitem__date" [attr.datetime]="post.publishedAt">{{ date(post.publishedAt) }}</time>
                    <p class="jitem__excerpt">{{ post.excerpt }}</p>
                  </div>
                </li>
              }
            </ul>
          </div>
        }
        @if (pages() > 1) {
          <nav class="container pager" [attr.aria-label]="'catalog.pages' | t" data-testid="journal-pager">
            @if (p.page > 1) {
              <a routerLink="/journal" [queryParams]="{ page: p.page - 1 === 1 ? null : p.page - 1 }" rel="prev"
                >← {{ 'catalog.prev' | t }}</a
              >
            }
            <span>{{ 'catalog.page' | t: { page: p.page, pages: pages() } }}</span>
            @if (p.page < pages()) {
              <a routerLink="/journal" [queryParams]="{ page: p.page + 1 }" rel="next">{{ 'catalog.next' | t }} →</a>
            }
          </nav>
        }
        <p class="container jfeed">
          <a [href]="feed" type="application/rss+xml" data-testid="rss-link">{{ 'journal.rss' | t }}</a>
        </p>
      }
      @case ('missing') {
        <app-not-found-page />
      }
      @case ('failed') {
        <app-load-failed />
      }
      @default {
        <div class="container section" aria-busy="true"></div>
      }
    }
  `,
})
export class JournalPage {
  private readonly api = inject(StorefrontApi);
  private readonly seo = inject(SeoService);
  private readonly config = inject(StoreConfig);
  private readonly i18n = inject(I18n);
  private readonly status = responseStatus();

  readonly gallery = this.config.gallery;
  readonly feed = JOURNAL_FEED;

  readonly state = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map(query => readPage(query.get('page'))),
      switchMap(page =>
        this.api.journalPosts(page, JOURNAL_PAGE_SIZE).pipe(
          map((paged): State => (paged.items.length ? { kind: 'ready', paged } : { kind: 'missing' })),
          catchError(e => of<State>(loadFailure(e))),
          tap(state => this.describe(state)),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  private readonly paged = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.paged : null;
  });

  readonly pages = computed(() => {
    const p = this.paged();
    return p ? Math.max(1, Math.ceil(p.totalCount / Math.max(1, p.pageSize))) : 1;
  });

  /** The newest post, across the full width: the gallery's first page only. */
  readonly featured = computed(() => {
    const p = this.paged();
    return p && p.page === 1 ? (p.items[0] ?? null) : null;
  });

  readonly grid = computed(() => {
    const p = this.paged();
    if (!p) return [];
    return this.featured() ? p.items.slice(1) : p.items;
  });

  date(iso: string): string {
    return formatDate(iso, this.i18n.locale);
  }

  private describe(state: State): void {
    if (state.kind === 'missing') {
      this.status(404);
      return;
    }
    if (state.kind !== 'ready') return;
    const store = this.config.store();
    const { page, items } = state.paged;
    const journal = this.i18n.t('journal.title');
    this.seo.set({
      title: `${journal}${page > 1 ? ` (${page})` : ''} | ${store?.name ?? ''}`,
      description: store?.seoDescription,
      path: `/journal${page > 1 ? `?page=${page}` : ''}`,
      image: items.find(i => i.cover)?.cover?.large ?? null,
      feed: { title: this.i18n.t('journal.feedTitle', { store: store?.name ?? '' }), path: JOURNAL_FEED },
    });
    this.seo.setJsonLd({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: store?.name ?? '', item: this.config.baseUrl + '/' },
        { '@type': 'ListItem', position: 2, name: journal, item: `${this.config.baseUrl}/journal` },
      ],
    });
  }
}
