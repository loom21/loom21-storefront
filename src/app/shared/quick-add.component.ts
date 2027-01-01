import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { ProductSummary } from '../core/api/types';
import { CartStore } from '../core/cart/cart.store';
import { CheckoutStore } from '../core/checkout/checkout.store';
import { I18n } from '../core/i18n/i18n.service';
import { StoreConfig } from '../core/store/store-config';
import { ToastService } from './toast';

type Failure = 'soldOut' | 'max' | 'error';

/**
 * The cardAction switch's quick-add (loom21 docs/MARKET_PLAN.md, M4), on a card whose product has canQuickAdd: "Add" puts
 * one in the cart through CartStore (the header's count follows) and says so in the shell's live region, with a link to
 * the cart. It first asks the API for a quote of what the cart would then hold, so a product sold out since the page was
 * rendered, or already in the cart as many times as can be bought, isn't added: the message says why and links to the
 * product's page. Prices are never taken from here. Without JavaScript (before hydration) it is a link to the product's
 * page. The caller shows it only with canQuickAdd and quick-add on.
 */
@Component({
  selector: 'app-quick-add',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (ready()) {
      <button
        type="button"
        class="qadd"
        [attr.aria-label]="label()"
        [attr.aria-disabled]="busy() || null"
        (click)="add()"
        data-testid="quick-add"
      >
        {{ text() }}
      </button>
    } @else {
      <a class="qadd" [href]="href()" [attr.aria-label]="label()" data-testid="quick-add">{{ text() }}</a>
    }
  `,
  styles: `
    .qadd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 40px;
      padding: 6px 12px;
      border: 1px solid var(--accent);
      border-radius: var(--radius-sm, 6px);
      background: var(--accent);
      color: var(--accent-text);
      font: inherit;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
    }
    .qadd:hover {
      background: var(--accent-deep, var(--accent));
      filter: brightness(1.08);
    }
    .qadd[aria-disabled='true'] {
      opacity: 0.7;
      cursor: progress;
    }
    .qadd:focus-visible {
      outline: 2px solid var(--focus-ring, var(--accent));
      outline-offset: 2px;
    }
  `,
})
export class QuickAddComponent {
  readonly product = input.required<ProductSummary>();

  private readonly checkout = inject(CheckoutStore);
  private readonly cart = inject(CartStore);
  private readonly config = inject(StoreConfig);
  private readonly i18n = inject(I18n);
  private readonly toasts = inject(ToastService);

  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly text = computed(() => this.i18n.t('quickAdd.button'));
  readonly label = computed(() => this.i18n.t('quickAdd.label', { name: this.product().name }));
  private readonly path = computed(() => ['/p', this.product().slug ?? String(this.product().id)]);
  readonly href = computed(() => `/p/${encodeURIComponent(this.path()[1])}`);

  constructor() {
    afterNextRender(() => this.ready.set(true));
  }

  async add(): Promise<void> {
    if (this.busy()) return;
    const p = this.product();
    const have = this.cart.quantityOf(p.id);
    if (!this.config.canOrder()) return this.fail('error');
    // What the buyer's own open checkout holds is still theirs to order, as on the product and cart pages.
    const most = p.availability.maxQuantity + (p.isService ? 0 : this.checkout.heldOf(p.id));
    if (have >= most) return this.fail('max');
    this.busy.set(true);
    try {
      const quote = await firstValueFrom(this.checkout.quote({ items: [{ productId: p.id, quantity: have + 1 }] }));
      const warning = quote.warnings.find(w => w.productId === p.id);
      const line = quote.lines.find(l => l.productId === p.id);
      if (!line || warning?.code === 'out_of_stock' || warning?.code === 'product_unavailable') return this.fail('soldOut');
      if (warning?.code === 'quantity_over_max' || line.quantity <= have) return this.fail('max');
      if (!this.cart.add(p.id, 1, line.maxQuantity)) {
        this.toasts.show({
          kind: 'error',
          text: this.i18n.t('cart.full'),
          link: { text: this.i18n.t('product.viewCart'), path: ['/cart'] },
        });
        return;
      }
      this.toasts.show({
        kind: 'ok',
        text: this.i18n.t('product.added'),
        link: { text: this.i18n.t('product.viewCart'), path: ['/cart'] },
      });
    } catch {
      this.fail('error');
    } finally {
      this.busy.set(false);
    }
  }

  private fail(reason: Failure): void {
    this.toasts.show({
      kind: 'error',
      text: this.i18n.t(`quickAdd.${reason}`, { name: this.product().name }),
      link: { text: this.i18n.t('quickAdd.viewProduct'), path: this.path() },
    });
  }
}
