import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, combineLatest, distinctUntilChanged, map, of, startWith, switchMap, tap } from 'rxjs';
import { loadFailure } from '../../core/api/api-error';
import { StorefrontApi } from '../../core/api/storefront-api';
import type { MessageType, Page } from '../../core/api/types';
import { SeoService, inlineText, pageDescription } from '../../core/seo/seo.service';
import { StoreConfig } from '../../core/store/store-config';
import { MarkdownPipe } from '../../shared/markdown.pipe';
import { MessageFormComponent, MessageProduct } from '../../shared/message-form.component';
import { LoadFailedComponent } from '../../shared/load-failed.component';
import { NotFoundPage } from '../not-found/not-found.page';

type State = { kind: 'loading' } | { kind: 'missing' } | { kind: 'failed' } | { kind: 'ready'; page: Page };

/** The page that carries each form. */
const FORM_PAGES: Record<string, MessageType> = { contact: 'contact', commissions: 'commission' };

/**
 * /pages/:type: a store page from its Markdown: a content page (about, process, commissions, workshops, contact) or a
 * legal one (terms, privacy, returns, shipping, seller details). Images in it load from https: or the store only.
 * The contact and commissions pages add their message form when the store takes it (GET /store's forms); ?product=
 * (a slug) puts that piece on the message.
 */
@Component({
  selector: 'app-legal-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MarkdownPipe, MessageFormComponent, NotFoundPage, LoadFailedComponent],
  template: `
    @let s = state();
    @switch (s.kind) {
      @case ('ready') {
        @if (gallery()) {
          @let h = heading(s.page);
          <div class="container gpage gread">
            <header class="title-block">
              <h1 data-testid="page-title">{{ h.title }}</h1>
            </header>
            <article class="prose gprose" [innerHTML]="h.body | markdown: 'figures'" data-testid="page-body"></article>
            @if (formFor(s.page.type); as kind) {
              <section class="mform-section">
                <app-message-form [kind]="kind" [product]="product()" (removeProduct)="clearProduct()" />
              </section>
            }
          </div>
        } @else {
          <article class="container section prose prose--page" [innerHTML]="body(s.page) | markdown" data-testid="page-body"></article>
          @if (formFor(s.page.type); as kind) {
            <section class="container mform-section">
              <app-message-form [kind]="kind" [product]="product()" (removeProduct)="clearProduct()" />
            </section>
          }
        }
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
export class LegalPage {
  private readonly api = inject(StorefrontApi);
  private readonly seo = inject(SeoService);
  private readonly config = inject(StoreConfig);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  readonly state = toSignal(
    this.route.paramMap.pipe(
      map(params => params.get('type') ?? ''),
      switchMap(type =>
        this.api.page(type).pipe(
          map((page): State => ({ kind: 'ready', page })),
          catchError(e => of<State>(loadFailure(e))),
          tap(state => {
            if (state.kind === 'ready')
              this.seo.set({
                title: `${state.page.title} | ${this.config.store()?.name ?? ''}`,
                description: pageDescription(state.page.bodyMarkdown),
                path: `/pages/${state.page.type}`,
              });
          }),
          startWith<State>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as State },
  );

  private readonly forms = computed(() => this.config.store()?.forms ?? { contact: false, commission: false });

  /** The form this page carries, when the store takes it. */
  formFor(type: string): MessageType | null {
    const kind = FORM_PAGES[type] ?? null;
    return kind && this.forms()[kind] ? kind : null;
  }

  /** ?product= on a form page: the piece, or null when there is none or it isn't published. */
  readonly product = toSignal(
    combineLatest([this.route.paramMap, this.route.queryParamMap]).pipe(
      map(([params, query]) => {
        const slug = query.get('product')?.trim();
        return slug && this.formFor(params.get('type') ?? '') ? slug : null;
      }),
      distinctUntilChanged(),
      switchMap(slug =>
        slug
          ? // A picked variant comes by its own id: the variant itself, so the message names it.
            this.api.product(slug, { group: false }).pipe(
              map((p): MessageProduct => ({ id: p.id, name: p.name, thumb: p.images[0]?.thumb ?? null })),
              catchError(() => of(null)),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );

  clearProduct(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { product: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  readonly gallery = this.config.gallery;

  /** The page's own heading when its Markdown has none. */
  body(page: Page): string {
    return /^\s*#\s/.test(page.bodyMarkdown) ? page.bodyMarkdown : `# ${page.title}\n\n${page.bodyMarkdown}`;
  }

  /** Gallery: the title block's title and the Markdown under it. */
  heading(page: Page): PageHeading {
    return pageHeading(page.title, page.bodyMarkdown);
  }
}

export interface PageHeading {
  title: string;
  body: string;
}

/**
 * A page's title and the rest of its Markdown, for the gallery's title block: the Markdown's leading `# heading` when
 * it starts with one (taken out of the body, so it isn't there twice), otherwise the page's title. The title is
 * shown as text, so its formatting goes; closing #s go too when a space is before them ("# Learn C#" keeps its own).
 */
export function pageHeading(title: string, markdown: string): PageHeading {
  const match = /^\s*#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*(?:\r?\n|$)/.exec(markdown);
  const heading = inlineText(match?.[1] ?? '');
  if (!match || !heading) return { title, body: markdown };
  return { title: heading, body: markdown.slice(match[0].length).replace(/^\s+/, '') };
}
