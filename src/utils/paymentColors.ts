import type { PaymentMethod } from '../types';
import { normalizePaymentMethod } from './inventoryEngine';

/**
 * Single source of truth for payment method text colors across
 * Financial Reports, Sales Ledger, Receipts, POS Checkout, and Expenses.
 *
 * Designed for crisp colored plain text (`font-medium text-xs`) with
 * zero dots and zero background pill boxes.
 */
export const PAYMENT_TEXT_COLORS: Record<PaymentMethod, string> = {
  cash: 'text-emerald-600 dark:text-emerald-400',
  khqr: 'text-pink-600 dark:text-pink-400',
  aba: 'text-sky-600 dark:text-sky-400',
  acleda: 'text-amber-600 dark:text-amber-400',
};

/**
 * Light-surface-only variants (used on always-white printable thermal receipts
 * so dark-mode screen previews stay high-contrast against white paper).
 */
const PAYMENT_LIGHT_SURFACE_TEXT_COLORS: Record<PaymentMethod, string> = {
  cash: 'text-emerald-600',
  khqr: 'text-pink-600',
  aba: 'text-sky-600',
  acleda: 'text-amber-600',
};

export function getPaymentTextColor(
  method?: PaymentMethod | string | null,
  options?: { lightSurfaceOnly?: boolean }
): string {
  const normalized = normalizePaymentMethod(method);
  if (options?.lightSurfaceOnly) {
    return PAYMENT_LIGHT_SURFACE_TEXT_COLORS[normalized];
  }
  return PAYMENT_TEXT_COLORS[normalized];
}

export function getPaymentLabelClass(
  method?: PaymentMethod | string | null,
  options?: { lightSurfaceOnly?: boolean }
): string {
  return `font-medium text-xs ${getPaymentTextColor(method, options)}`;
}
