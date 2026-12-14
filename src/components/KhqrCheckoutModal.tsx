import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  QrCode,
  X,
} from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import type {
  KhqrCreateOrderItem,
  KhqrSettlementMeta,
  PaymentMethod,
} from '../types';
import type { TranslationSet } from '../i18n/translations';
import { getSavedShopQrImage, notifyVerifiedSale } from '../services/paymentApi';
import { playPaymentSuccessChime } from '../utils/sound';

export interface KhqrConfirmResult {
  ok: boolean;
  orderNumber?: string;
  error?: string;
}

export interface KhqrCheckoutModalProps {
  open: boolean;
  orderId: string;
  orderNumber: string;
  amountKhr: number;
  amountUsd: number;
  paymentMethod: PaymentMethod;
  cashier: string;
  items: KhqrCreateOrderItem[];
  soundEnabled: boolean;
  isKm: boolean;
  t: TranslationSet;
  onConfirmed: (meta: KhqrSettlementMeta) => Promise<KhqrConfirmResult>;
  onCancel: () => void;
}

function formatKhr(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ៛`;
}

function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function getMethodLabel(method: PaymentMethod, t: TranslationSet): string {
  return t.paymentMethods[method] || t.paymentMethods.khqr;
}

export const KhqrCheckoutModal: React.FC<KhqrCheckoutModalProps> = ({
  open,
  orderId,
  orderNumber,
  amountKhr,
  amountUsd,
  paymentMethod,
  cashier,
  items,
  soundEnabled,
  isKm,
  t,
  onConfirmed,
  onCancel,
}) => {
  const [shopQrImage, setShopQrImage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verified, setVerified] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setShopQrImage(getSavedShopQrImage());
    setSubmitting(false);
    setVerified(false);
    setErrorMessage(null);
  }, [open, orderId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !verified) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, submitting, verified, onCancel]);

  if (!open) return null;

  const methodLabel = getMethodLabel(paymentMethod, t);

  const handleVerifyAndComplete = async () => {
    if (submitting || verified) return;
    setErrorMessage(null);
    setSubmitting(true);

    // Play immediate auditory confirmation if POS sound is enabled
    playPaymentSuccessChime(soundEnabled);

    const settledAt = new Date().toISOString();
    const meta: KhqrSettlementMeta = {
      orderId,
      provider: 'counter',
      status: 'paid',
      verificationMethod: 'counter_verify',
      settledAt,
    };

    try {
      const outcome = await onConfirmed(meta);
      if (!outcome.ok) {
        setErrorMessage(
          outcome.error ||
            (isKm ? 'មិនអាចកត់ត្រាការលក់បានទេ។' : 'Could not complete sale. Please check stock.')
        );
        setSubmitting(false);
        return;
      }

      setVerified(true);

      // Fire-and-forget Telegram receipt for digital payments (never Cash)
      if (paymentMethod !== 'cash') {
        void notifyVerifiedSale({
          orderId: outcome.orderNumber || orderNumber,
          paymentMethod,
          totalKhr: amountKhr,
          totalUsd: amountUsd,
          cashierName: cashier,
          timestamp: settledAt,
          items,
        });
      }
    } catch {
      setErrorMessage(
        isKm ? 'មិនអាចកត់ត្រាការលក់បានទេ។' : 'Could not complete sale. Please try again.'
      );
      setSubmitting(false);
    }
  };

  const checklistSteps = [
    t.sales.khqrCheckPhone,
    t.sales.khqrCheckTelegram,
    t.sales.khqrCheckTap,
  ];

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-0 sm:p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget && !submitting && !verified) {
            onCancel();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="verify-bank-transfer-title"
          className={`w-full ${
            shopQrImage && !verified ? 'sm:max-w-[680px]' : 'sm:max-w-[420px]'
          } rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111B16] border border-slate-200/90 dark:border-[#24352C] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]`}
        >
          {/* Minimalist Header */}
          <div className="px-5 pt-4 pb-3.5 border-b border-slate-100 dark:border-[#1E2D25] flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  {methodLabel}
                </span>
                <span className="text-slate-300 dark:text-[#2D4036]">·</span>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#94A39B]">
                  {orderNumber}
                </span>
              </div>
              <h2
                id="verify-bank-transfer-title"
                className="text-base font-semibold tracking-tight text-slate-900 dark:text-[#F1F5F3]"
              >
                {t.sales.khqrTitle}
              </h2>
            </div>

            {!verified && (
              <button
                type="button"
                onClick={onCancel}
                disabled={submitting}
                aria-label={t.common.close}
                className="w-9 h-9 rounded-xl inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-[#94A39B] dark:hover:text-[#F1F5F3] hover:bg-slate-100 dark:hover:bg-[#18251F] transition-colors disabled:opacity-40 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Body */}
          {verified ? (
            <div className="px-6 py-10 flex flex-col items-center text-center gap-3">
              <div className="w-14 h-14 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-semibold text-slate-900 dark:text-[#F1F5F3]">
                  {t.sales.khqrVerifiedTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-[#94A39B]">
                  {t.sales.khqrVerifiedDesc}
                </p>
              </div>
              <div className="mt-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#0D1511] border border-slate-200/80 dark:border-[#24352C] flex items-baseline gap-2.5 tabular-nums">
                <span className="text-base font-bold text-slate-900 dark:text-[#F1F5F3]">
                  {formatKhr(amountKhr)}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-[#94A39B]">
                  {formatUsd(amountUsd)}
                </span>
              </div>
            </div>
          ) : (
            <div
              className={`px-5 py-4 overflow-y-auto ${
                shopQrImage
                  ? 'grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch'
                  : 'space-y-4'
              }`}
            >
              {/* Left Side (Amount Due + Verification Checklist) */}
              <div className={shopQrImage ? 'flex flex-col gap-3.5 min-w-0' : 'space-y-4'}>
                {/* Exact KHR & USD Total Due */}
                <div className="rounded-xl border border-slate-200/80 dark:border-[#24352C] bg-slate-50/70 dark:bg-[#0D1511] px-4 py-4 text-center">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-[#94A39B]">
                    {t.sales.khqrTotalDue}
                  </div>
                  <div className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-[#F1F5F3] tabular-nums">
                    {formatKhr(amountKhr)}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {formatUsd(amountUsd)}
                  </div>
                </div>

                {!shopQrImage && (
                  <p className="text-xs text-center text-slate-500 dark:text-[#94A39B] px-2">
                    {t.sales.khqrNoQrSaved}
                  </p>
                )}

                {/* Compact 3-Point Counter Verification Checklist */}
                <div
                  className={`rounded-xl border border-slate-200/80 dark:border-[#24352C] bg-white dark:bg-[#14201A] px-4 py-3.5 ${
                    shopQrImage ? 'flex-1 flex flex-col justify-center' : ''
                  }`}
                >
                  <ol className="space-y-2.5">
                    {checklistSteps.map((label, idx) => (
                      <li
                        key={idx}
                        className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-[#D5DFDA]"
                      >
                        <span className="w-5 h-5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold tabular-nums inline-flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="leading-snug">{label}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </div>

              {/* Right Side: Larger Equal-Sized Shop Counter KHQR Image */}
              {shopQrImage && (
                <div className="flex items-stretch min-w-0">
                  <div className="w-full h-full min-h-[240px] p-3 rounded-2xl bg-white border border-slate-200/90 dark:border-[#24352C] shadow-xs flex items-center justify-center">
                    <img
                      src={shopQrImage}
                      alt={t.settings.shopQrTitle}
                      className="w-full h-full max-h-[300px] sm:max-h-[320px] aspect-square object-contain rounded-xl"
                    />
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  className={`${
                    shopQrImage ? 'sm:col-span-2 ' : ''
                  }rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/80 dark:bg-rose-500/10 px-3.5 py-2.5 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}
            </div>
          )}

          {/* Action Footer */}
          {!verified && (
            <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-100 dark:border-[#1E2D25] flex flex-col gap-2">
              <button
                type="button"
                onClick={handleVerifyAndComplete}
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-[#0D5C3E] hover:bg-[#0A4A32] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99] disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{t.sales.khqrVerifying}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{t.sales.khqrVerifyBtn}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onCancel}
                disabled={submitting}
                className="w-full h-11 rounded-xl border border-slate-200/90 dark:border-[#24352C] bg-white dark:bg-[#15221c] text-slate-600 dark:text-[#B9C8C0] hover:bg-slate-50 dark:hover:bg-[#1B2B24] hover:text-slate-900 dark:hover:text-[#F1F5F3] text-sm font-medium transition-colors disabled:opacity-50"
              >
                {t.common.cancel}
              </button>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
