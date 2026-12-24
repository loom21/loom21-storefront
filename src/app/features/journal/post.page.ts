import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap, tap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { Post } from '../../core/api/types';
import { formatDate } from '../../core/format';
import { responseStatus } from '../../core/http-status';
import { I18n, TPipe } from '../../core/i18n/i18n.service';
import { SeoService, articleJsonLd } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { ProductCardComponent } from '../../shared/product-card.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { NotFoundPage } from '../not-found/not-found.page';
import { JOURNAL_FEED } from './journal.page';

type State = { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'ready'; post: Post };

/** Facebook's and Pinterest's share pages: plain links, nothing of theirs loads on the store. */
export function shareLinks(url: string, title: string, image: string | null): { facebook: string; pinterest: string } {
  const q = encodeURIComponent;
  return {
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${q(url)}`,
    pinterest: `https://www.pinterest.com/pin/create/button/?url=${q(url)}${image ? `&media=${q(image)}` : ''}&description=${q(title)}`,
  };
}

/**
 * /journal/:slug: one post, rendered on the server with its Article JSON-LD. A draft, a post scheduled for later or an
 * unknown slug is a 404. The body is the merchant's Markdown (sanitised), its images as captioned figures; then the
 * works in the post, share links (no third-party scripts: "Copy link" is a link to the post that copies itself once
 * the page has loaded), and the previous (older) and next (newer) posts. Default stores get the same, plainer.
 */
@Component({
  selector: 'app-post-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, TPipe, MarkdownPipe, ProductCardComponent, NotFoundPage, LoadFailedComponent],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('ready') {
        @let p = s.post;
        <article class="post" [class.gpost]="gallery()" data-testid="post">
          @if (p.cover && gallery()) {
            <div class="post__cover container">
              <img [src]="p.cover.large" alt="" width="1600" height="900" fetchpriority="high" decoding="async" />
            </div>
          }
          <div class="container post__main" [class]="gallery() ? 'gpage' : 'section'">
            <div class="post__column">
              @if (gallery()) {
                <header class="title-block">
                  <p class="eyebrow">
                    <a routerLink="/journal">{{ 'journal.title' | t }}</a>
                  </p>
                  <h1>{{ p.title }}</h1>
                  <time class="post__date" [attr.datetime]="p.publishedAt" data-testid="post-date">{{ date(p.publishedAt) }}</time>
                </header>
              } @else {
                <nav class="crumbs" [attr.aria-label]="'nav.breadcrumb' | t">
                  <a routerLink="/">{{ 'nav.home' | t }}</a> / <a routerLink="/journal">{{ 'journal.title' | t }}</a>
                </nav>
                <h1 class="post__title">{{ p.title }}</h1>
                <time class="post__date" [attr.datetime]="p.publishedAt" data-testid="post-date">{{ date(p.publishedAt) }}</time>
              }
              @if (p.cover && !gallery()) {
                <img class="post__image" [src]="p.cover.large" alt="" width="1200" height="675" fetchpriority="high" decoding="async" />
              }
              <div class="prose post__body" [innerHTML]="p.bodyMarkdown | markdown: 'figures'" data-testid="post-body"></div>

              <p class="post__share" data-testid="share">
                <span class="post__share-label">{{ 'journal.share' | t }}</span>
                <a [href]="share().facebook" target="_blank" rel="noopener noreferrer" data-testid="share-facebook">{{
                  'journal.shareFacebook' | t
                }}</a>
                <a [href]="share().pinterest" target="_blank" rel="noopener noreferrer" data-testid="share-pinterest">{{
                  'journal.sharePinterest' | t
                }}</a>
                <a [href]="url()" (click)="copy($event)" data-testid="share-copy">{{ 'journal.copyLink' | t }}</a>
                <span class="post__copied" role="status">
                  @if (copied()) {
                    {{ 'journal.copied' | t }}
                  }
                </span>
              </p>
            </div>

            @if (p.products.length) {
              <section class="gsection post__works" data-testid="works">
                <h2 [class]="gallery() ? 'gsection__title' : 'section__title'">{{ 'journal.worksInPost' | t }}</h2>
                <div [class]="gallery() ? 'ggrid' : gridClass()">
                  @for (item of p.products; track item.id) {
                    <app-product-card [product]="item" />
                  }
                </div>
              </section>
            }

            @if (p.previous || p.next) {
              <nav class="post__nav" [attr.aria-label]="'journal.posts' | t" data-testid="post-nav">
                @if (p.previous; as previous) {
                  <a class="post__prev" [routerLink]="['/journal', previous.slug]" data-testid="post-previous">
                    <span class="post__nav-label">← {{ 'journal.previous' | t }}</span>
                    <span class="post__nav-title">{{ previous.title }}</span>
                  </a>
                }
                @if (p.next; as next) {
                  <a class="post__next" [routerLink]="['/journal', next.slug]" data-testid="post-next">
                    <span class="post__nav-label">{{ 'journal.next' | t }} →</span>
                    <span class="post__nav-title">{{ next.title }}</span>
                  </a>
                }
              </nav>
            }
          </div>
        </article>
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
export class PostPage {
  private readonly api = inject(StorefrontApi);
  private readonly seo = inject(SeoService);
  private readonly config = inject(StoreConfig);
  private readonly i18n = inject(I18n);
  private readonly status = responseStatus();

  readonly gallery = this.config.gallery;
  readonly gridClass = this.config.gridClass;
  readonly copied = signal(false);

  readonly state = toSignal(
    inject(ActivatedRoute).paramMap.pipe(
      map(params => params.get('slug') ?? ''),
      switchMap(slug =>
        this.api.journalPost(slug).pipe(
          map((post): State => ({ kind: 'ready', post })),
          catchError(e => of<State>(loadFailure(e))),
          tap(state => this.describe(state)),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
      tap(() => this.copied.set(false)),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  private readonly post = computed(() => {
    const s = this.state();
    return s.kind === 'ready' ? s.post : null;
  });

  /** The post's own address (the store's base URL), for sharing and the canonical link. */
  readonly url = computed(() => {
    const p = this.post();
    return p ? `${this.config.baseUrl}/journal/${encodeURIComponent(p.slug)}` : '';
  });

  readonly share = computed(() => {
    const p = this.post();
    return shareLinks(this.url(), p?.title ?? '', p?.cover?.large ?? null);
  });

  date(iso: string): string {
    return formatDate(iso, this.i18n.locale);
  }

  /** With the clipboard (a secure page, after hydration) the link copies itself; otherwise it opens the post. */
  copy(event: MouseEvent): void {
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (!clipboard || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    clipboard.writeText(this.url()).then(
      () => this.copied.set(true),
      () => this.copied.set(false),
    );
  }

  private describe(state: State): void {
    if (state.kind === 'missing') {
      this.status(404);
      return;
    }
    if (state.kind !== 'ready') return;
    const p = state.post;
    const store = this.config.store();
    const storeName = store?.name ?? '';
    const path = `/journal/${encodeURIComponent(p.slug)}`;
    const url = this.config.baseUrl + path;
    const image = p.cover?.large ?? null;
    this.seo.set({
      title: `${p.title} | ${storeName}`,
      description: p.excerpt,
      path,
      image,
      type: 'article',
      published: p.publishedAt,
      modified: p.updatedAt,
      feed: { title: this.i18n.t('journal.feedTitle', { store: storeName }), path: JOURNAL_FEED },
    });
    const journal = this.i18n.t('journal.title');
    this.seo.setJsonLd([
      articleJsonLd({
        title: p.title,
        excerpt: p.excerpt,
        publishedAt: p.publishedAt,
        updatedAt: p.updatedAt,
        image,
        url,
        storeName,
        storeLogo: store?.logoUrl,
      }),
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: storeName, item: this.config.baseUrl + '/' },
          { '@type': 'ListItem', position: 2, name: journal, item: `${this.config.baseUrl}/journal` },
          { '@type': 'ListItem', position: 3, name: p.title, item: url },
        ],
      },
    ]);
  }
}
