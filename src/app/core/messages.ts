import type { Problem } from './api/api-error';
import type { Budget, CommissionSize, MessageDetails, MessageRequest, MessageType, Occasion } from './api/types';

/** The codes POST /messages accepts for a commission's details, in the order the form lists them. */
export const OCCASIONS: readonly Occasion[] = ['birthday', 'wedding', 'anniversary', 'memorial', 'corporate', 'other'];
export const SIZES: readonly CommissionSize[] = ['10x15', '13x18', '21x30', '30x40', 'larger', 'not-sure'];
export const BUDGETS: readonly Budget[] = ['up-to-30', '30-60', '60-120', '120-plus', 'not-sure'];

/** What the form holds; selects are '' when nothing is chosen. */
export interface MessageFormValues {
  name: string;
  email: string;
  message: string;
  occasion: Occasion | '';
  plants: string;
  size: CommissionSize | '';
  budget: Budget | '';
  deadline: string;
  website: string;
}

/** Today in the shopper's own time zone, as YYYY-MM-DD (what <input type="date"> holds). */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A YYYY-MM-DD date that is a real day and not before today. */
export function isValidDeadline(value: string, today = todayIso()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return false;
  return value >= today;
}

/**
 * The request body: trimmed, a contact message without `details`, a commission with only the details that are filled
 * (null when none are). No phone: the forms don't ask for one.
 */
export function buildMessage(type: MessageType, v: MessageFormValues, productId: number | null, language: string): MessageRequest {
  const body: MessageRequest = {
    type,
    name: v.name.trim(),
    email: v.email.trim(),
    phone: null,
    message: v.message.trim(),
    productId,
    language,
    consent: true,
    website: v.website,
  };
  if (type === 'commission') {
    const details: MessageDetails = {};
    if (v.occasion) details.occasion = v.occasion;
    if (v.plants.trim()) details.plants = v.plants.trim();
    if (v.size) details.size = v.size;
    if (v.budget) details.budget = v.budget;
    if (v.deadline) details.deadline = v.deadline;
    body.details = Object.keys(details).length ? details : null;
  }
  return body;
}

const FIELDS = ['name', 'email', 'message', 'consent', 'occasion', 'plants', 'size', 'budget', 'deadline'] as const;
export type MessageField = (typeof FIELDS)[number];

/** The form fields a 422's `errors` names ("Email", "details.size", "Details.Deadline"…); others are left out. */
export function fieldErrors(problem: Problem | null | undefined): MessageField[] {
  const found = new Set<MessageField>();
  for (const key of Object.keys(problem?.errors ?? {})) {
    const name = key
      .replace(/^\$?\.?/, '')
      .replace(/^details\./i, '')
      .toLowerCase();
    const field = FIELDS.find(f => f === name);
    if (field) found.add(field);
  }
  return [...found];
}
