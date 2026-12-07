import { ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../core/api/api-error';
import { StorefrontApi } from '../core/api/storefront-api';
import type { Budget, CommissionSize, MessageType, Occasion } from '../core/api/types';
import { I18n, TPipe, TextKey, TextParams } from '../core/i18n/i18n.service';
import {
  BUDGETS,
  MessageField,
  OCCASIONS,
  SIZES,
  buildMessage,
  fieldErrors,
  isValidDeadline,
  maskDate,
  parseDeadline,
} from '../core/messages';
import { StoreConfig } from '../core/store/store-config';

/** The piece a message is about ("Ask about this piece", "Commission something similar"). */
export interface MessageProduct {
  id: number;
  name: string;
  thumb: string | null;
}

type State = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; email: string } | { kind: 'error'; text: string };

/** Required, and between min and max characters once trimmed (what the API counts). */
const text =
  (min: number, max: number): ValidatorFn =>
  (control: AbstractControl): ValidationErrors | null => {
    const length = String(control.value ?? '').trim().length;
    if (!length) return { required: true };
    if (length < min) return { minlength: { requiredLength: min } };
    if (length > max) return { maxlength: { requiredLength: max } };
    return null;
  };

/** Empty, or dd.mm.yyyy (badDate otherwise) of today or later (pastDate). */
const deadline: ValidatorFn = control => {
  const text = String(control.value ?? '').trim();
  if (!text) return null;
  const iso = parseDeadline(text);
  if (!iso || !isValidDeadline(iso, '0000-01-01')) return { badDate: true };
  return isValidDeadline(iso) ? null : { pastDate: true };
};

/**
 * The contact form, or the commission form with its details (occasion, plants, size, budget, wanted by). Posts to
 * POST /messages from the browser with the publishable key, like checkout; nothing from anywhere else. A hidden
 * "website" field catches bots: the API answers it like any message and keeps nothing. Rendered on the server, the
 * Send button stays off until the page is live, so a form can't be submitted without JavaScript (it would put the
 * message in the URL); the store's email address under it works without.
 */
@Component({
  selector: 'app-message-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, TPipe],
  template: `
    @let st = state();
    <div class="mform" [class.mform--commission]="kind() === 'commission'" data-testid="message-form" [attr.data-kind]="kind()">
      @if (product(); as p) {
        <div class="mform__about" data-testid="form-about">
          @if (p.thumb) {
            <img [src]="p.thumb" alt="" width="48" height="60" loading="lazy" />
          }
          <span>{{ 'form.about' | t: { name: p.name } }}</span>
          @if (st.kind !== 'sent') {
            <button
              type="button"
              class="mform__remove"
              (click)="removeProduct.emit()"
              [attr.aria-label]="'form.removeProduct' | t: { name: p.name }"
              data-testid="form-remove-product"
            >
              ×
            </button>
          }
        </div>
      }

      @if (st.kind === 'sent') {
        <p class="notice mform__sent" role="status" data-testid="form-sent">
          {{ 'form.sent' | t: { name: storeName(), email: st.email } }}
        </p>
      } @else {
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <label class="field">
            <span>{{ 'form.name' | t }} *</span>
            <input
              type="text"
              formControlName="name"
              autocomplete="name"
              maxlength="100"
              required
              [attr.aria-invalid]="!!error('name')"
              data-testid="form-name"
            />
            @if (error('name'); as e) {
              <small class="field__error">{{ e }}</small>
            }
          </label>
          <label class="field">
            <span>{{ 'form.email' | t }} *</span>
            <input
              type="email"
              formControlName="email"
              autocomplete="email"
              maxlength="254"
              required
              [attr.aria-invalid]="!!error('email')"
              data-testid="form-email"
            />
            @if (error('email'); as e) {
              <small class="field__error">{{ e }}</small>
            }
          </label>

          @if (kind() === 'commission') {
            <fieldset class="mform__details" data-testid="form-details">
              <legend>
                {{ 'form.details' | t }} <span class="muted">({{ 'form.optional' | t }})</span>
              </legend>
              <label class="field">
                <span>{{ 'form.occasion' | t }}</span>
                <select formControlName="occasion" [attr.aria-invalid]="!!error('occasion')" data-testid="form-occasion">
                  <option value="">{{ 'form.choose' | t }}</option>
                  @for (code of occasions; track code) {
                    <option [value]="code">{{ 'form.occasion.' + code | t }}</option>
                  }
                </select>
                @if (error('occasion'); as e) {
                  <small class="field__error">{{ e }}</small>
                }
              </label>
              <label class="field">
                <span>{{ 'form.plants' | t }}</span>
                <input
                  type="text"
                  formControlName="plants"
                  maxlength="200"
                  [attr.placeholder]="'form.plantsHint' | t"
                  [attr.aria-invalid]="!!error('plants')"
                  data-testid="form-plants"
                />
                @if (error('plants'); as e) {
                  <small class="field__error">{{ e }}</small>
                }
              </label>
              <div class="row">
                <label class="field">
                  <span>{{ 'form.size' | t }}</span>
                  <select formControlName="size" [attr.aria-invalid]="!!error('size')" data-testid="form-size">
                    <option value="">{{ 'form.choose' | t }}</option>
                    @for (code of sizes; track code) {
                      <option [value]="code">{{ 'form.size.' + code | t }}</option>
                    }
                  </select>
                  @if (error('size'); as e) {
                    <small class="field__error">{{ e }}</small>
                  }
                </label>
                <label class="field">
                  <span>{{ 'form.budget' | t }}</span>
                  <select formControlName="budget" [attr.aria-invalid]="!!error('budget')" data-testid="form-budget">
                    <option value="">{{ 'form.choose' | t }}</option>
                    @for (code of budgets; track code) {
                      <option [value]="code">{{ 'form.budget.' + code | t }}</option>
                    }
                  </select>
                  @if (error('budget'); as e) {
                    <small class="field__error">{{ e }}</small>
                  }
                </label>
              </div>
              <label class="field">
                <span>{{ 'form.deadline' | t }}</span>
                <input
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  maxlength="10"
                  formControlName="deadline"
                  [placeholder]="'form.datePlaceholder' | t"
                  (input)="maskDeadline($event)"
                  [attr.aria-invalid]="!!error('deadline')"
                  data-testid="form-deadline"
                />
                @if (error('deadline'); as e) {
                  <small class="field__error">{{ e }}</small>
                }
              </label>
            </fieldset>
          }

          <label class="field">
            <span>{{ (kind() === 'commission' ? 'form.commissionMessage' : 'form.message') | t }} *</span>
            <textarea
              formControlName="message"
              rows="6"
              maxlength="4000"
              required
              [attr.aria-invalid]="!!error('message')"
              data-testid="form-message"
            ></textarea>
            @if (error('message'); as e) {
              <small class="field__error">{{ e }}</small>
            }
          </label>

          @if (kind() === 'commission') {
            <p class="small muted mform__note">{{ 'form.photosNote' | t: { name: storeName() } }}</p>
          }

          <div class="hp" aria-hidden="true">
            <label>Website <input type="text" name="website" formControlName="website" tabindex="-1" autocomplete="off" /></label>
          </div>

          <label class="choice mform__consent">
            <input type="checkbox" formControlName="consent" [attr.aria-invalid]="!!error('consent')" data-testid="form-consent" />
            <span>
              <span>{{ 'form.consentBefore' | t }}</span>
              @if (privacyPage()) {
                <span>
                  (<a routerLink="/pages/privacy" target="_blank">{{ 'form.consentLink' | t }}</a
                  >)</span
                >
              }
              <span>{{ 'form.consentAfter' | t }}</span>
            </span>
          </label>
          @if (error('consent'); as e) {
            <small class="field__error mform__consent-error">{{ e }}</small>
          }

          @if (st.kind === 'error') {
            <p class="notice notice--error" role="alert" data-testid="form-error">{{ st.text }}</p>
          }

          <button
            type="submit"
            class="button button--primary mform__send"
            [disabled]="!ready() || st.kind === 'sending'"
            data-testid="form-send"
          >
            {{ (st.kind === 'sending' ? 'form.sending' : 'form.send') | t }}
          </button>
        </form>
      }

      @if (supportEmail(); as email) {
        <p class="small muted mform__alt" data-testid="form-alt">
          {{ 'form.orWrite' | t }} <a [href]="'mailto:' + email">{{ email }}</a>
        </p>
      }
    </div>
  `,
})
export class MessageFormComponent {
  private readonly api = inject(StorefrontApi);
  private readonly i18n = inject(I18n);
  private readonly config = inject(StoreConfig);

  readonly kind = input.required<MessageType>();
  readonly product = input<MessageProduct | null>(null);
  /** The shopper took the piece off the message (the page drops ?product=). */
  readonly removeProduct = output<void>();

  readonly occasions = OCCASIONS;
  readonly sizes = SIZES;
  readonly budgets = BUDGETS;

  readonly storeName = computed(() => this.config.store()?.name ?? '');
  readonly supportEmail = computed(() => this.config.store()?.supportEmail ?? null);
  readonly privacyPage = computed(() => this.config.pages().some(p => p.type === 'privacy'));

  readonly state = signal<State>({ kind: 'idle' });
  /** On once the page is live in the browser (never on the server). */
  readonly ready = signal(false);
  private readonly submitted = signal(false);
  /** Fields the API's 422 named. */
  private readonly serverErrors = signal<MessageField[]>([]);

  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', text(1, 100)],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    message: ['', text(10, 4000)],
    occasion: ['' as Occasion | ''],
    plants: ['', Validators.maxLength(200)],
    size: ['' as CommissionSize | ''],
    budget: ['' as Budget | ''],
    deadline: ['', deadline],
    website: [''],
    consent: [false, Validators.requiredTrue],
  });

  constructor() {
    afterNextRender(() => this.ready.set(true));
  }

  /** The text under a field, once it was left or the form was sent; null when it's fine. */
  error(name: MessageField): string | null {
    const control = this.form.controls[name];
    if (control.invalid && (control.touched || this.submitted())) {
      const e = control.errors ?? {};
      const say = (key: TextKey, params?: TextParams) => this.i18n.t(key, params);
      if (name === 'consent') return say('form.consentRequired');
      if (e['required']) return say('form.required');
      if (e['email']) return say('form.invalidEmail');
      if (e['minlength']) return say('form.tooShort', { n: e['minlength'].requiredLength });
      if (e['maxlength']) return say('form.tooLong', { n: e['maxlength'].requiredLength });
      if (e['badDate']) return say('form.badDate');
      if (e['pastDate']) return say('form.pastDate');
      return say('form.invalid');
    }
    if (this.serverErrors().includes(name)) return this.i18n.t(name === 'email' ? 'form.invalidEmail' : 'form.invalid');
    return null;
  }

  /** The date field's dots as the shopper types (not while deleting, so a dot can be taken back). */
  maskDeadline(event: Event): void {
    if (!(event as InputEvent).inputType?.startsWith('insert')) return;
    const input = event.target as HTMLInputElement;
    const masked = maskDate(input.value);
    if (masked !== input.value) this.form.controls.deadline.setValue(masked);
  }

  async submit(): Promise<void> {
    if (!this.ready() || this.state().kind === 'sending') return;
    this.submitted.set(true);
    this.serverErrors.set([]);
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      this.state.set({ kind: 'error', text: this.i18n.t('error.validation_failed') });
      return;
    }
    const body = buildMessage(this.kind(), this.form.getRawValue(), this.product()?.id ?? null, this.i18n.language);
    this.state.set({ kind: 'sending' });
    try {
      await firstValueFrom(this.api.sendMessage(body));
      this.state.set({ kind: 'sent', email: body.email });
    } catch (e) {
      const error = ApiError.from(e);
      if (error.status === 422) this.serverErrors.set(fieldErrors(error.problem));
      this.state.set({ kind: 'error', text: this.describe(error) });
    }
  }

  private describe(error: ApiError): string {
    if (error.status === 429) {
      const email = this.supportEmail();
      return email ? this.i18n.t('form.rateLimited', { email }) : this.i18n.t('error.rate_limited');
    }
    if (error.status === 422) return this.i18n.t('error.validation_failed');
    return this.i18n.error(error);
  }
}
