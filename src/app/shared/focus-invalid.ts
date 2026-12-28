import { ElementRef, Injector, afterNextRender, inject } from '@angular/core';

/** Form controls only (.ng-touched): the promo field in the checkout's summary marks itself invalid too, and isn't the form's. */
const INVALID = ['input', 'select', 'textarea']
  .flatMap(tag => [`${tag}.ng-invalid`, `${tag}.ng-touched[aria-invalid='true']`])
  .map(selector => `${selector}:not([disabled])`)
  .join(', ');

/**
 * For a form's component: takes the buyer to the first field that stops the form (in the page's order), once its error
 * is on screen. On a phone the button is far below the fields, so without it nothing seems to happen. In the middle of
 * the screen, clear of the sticky header. Call it in the constructor or a field; the function it gives, after a refusal.
 */
export function injectFocusInvalid(): () => void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef);
  const injector = inject(Injector);
  return () =>
    afterNextRender(
      () => {
        const field = host.nativeElement.querySelector<HTMLElement>(INVALID);
        field?.focus({ preventScroll: true });
        field?.scrollIntoView({ block: 'center' });
      },
      { injector },
    );
}
