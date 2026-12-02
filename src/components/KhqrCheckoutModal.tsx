import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Delete,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  KhqrCreateOrderItem,
  KhqrCreateResponse,
  KhqrProviderName,
  KhqrSettlementMeta,
  PaymentMethod,
} from '../types';
import type { TranslationSet } from '../i18n/translations';
import { formatKhr } from '../utils/format';
import {
  checkKhqrPaymentStatus,
  createKhqrPaymentSession,
  isKhqrBackendConfigured,
  PaymentApiError,
  playPaymentConfirmationChime,
  submitKhqrManagerOverride,
} from '../services/paymentApi';
import { ModalPortal } from './ModalPortal';

const POLL_INTERVAL_MS = 2500;
const FALLBACK_TTL_MS = 5 * 60 * 1000;

interface QrMatrixSvgProps {
  value: string;
  size?: number;
}

const QrMatrixSvg: React.FC<QrMatrixSvgProps> = ({ value, size = 216 }) => {
  const qrData = useMemo(() => {
    try {
      const qr = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      const parts: string[] = [];
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
          if (qr.modules.get(row, col)) {
            parts.push(`M${col},${row}h1v1h-1z`);
          }
        }
      }
      return { count, path: parts.join('') };
    } catch {
      return null;
    }
  }, [value]);

  if (!qrData) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-xl bg-stone-100 text-xs text-stone-500"
      >
        QR Error
      </div>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${qrData.count} ${qrData.count}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="KHQR payment code"
      className="block"
    >
      <rect width={qrData.count} height={qrData.count} fill="#FFFFFF" />
      <path d={qrData.path} fill="#111827" />
    </svg>
  );
};

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getProviderBadgeLabel(provider: KhqrProviderName): string {
  if (provider === 'aba_payway') return 'ABA PayWay';
  if (provider === 'acleda') return 'ACLEDA';
  return 'Bakong KHQR';
}

export interface KhqrCheckoutModalProps {
  open: boolean;
  orderId: string;
  orderNumber: string;
  amountKhr: number;
  amountUsd: number;
  paymentMethod: PaymentMethod;
  cashier: string;
  customerName?: string;
  note?: string;
  items: KhqrCreateOrderItem[];
  isKm: boolean;
  t: TranslationSet;
  onConfirmed: (meta: KhqrSettlementMeta) => Promise<boolean>;
  onExpired: () => void;
  onCancel: () => void;
}

type ModalPhase = 'loading' | 'scanning' | 'override_pin' | 'confirmed' | 'expired' | 'error';

export const KhqrCheckoutModal: React.FC<KhqrCheckoutModalProps> = ({
  open,
  orderId,
  orderNumber,
  amountKhr,
  amountUsd,
  paymentMethod,
  cashier,
  customerName,
  note,
  items,
  isKm,
  t,
  onConfirmed,
  onExpired,
  onCancel,
}) => {
  const [phase, setPhase] = useState<ModalPhase>('loading');
  const [session, setSession] = useState<KhqrCreateResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [remainingMs, setRemainingMs] = useState<number>(FALLBACK_TTL_MS);
  const [confirmedMode, setConfirmedMode] = useState<'paid' | 'overridden'>('paid');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSubmitting, setPinSubmitting] = useState(false);
  const [attemptNonce, setAttemptNonce] = useState(0);

  const confirmedOnceRef = useRef(false);
  const expiredOnceRef = useRef(false);
  const pollInFlightRef = useRef(false);
  const commitInProgressRef = useRef(false);

  const handleSettlementConfirmed = useCallback(
    async (meta: KhqrSettlementMeta) => {
      if (confirmedOnceRef.current) return;
      confirmedOnceRef.current = true;
      commitInProgressRef.current = true;

      setConfirmedMode(meta.status);
      setPhase('confirmed');
      playPaymentConfirmationChime();

      try {
        const committed = await onConfirmed(meta);
        if (!committed) {
          confirmedOnceRef.current = false;
          commitInProgressRef.current = false;
          setErrorMessage(
            isKm
              ? 'ការទូទាត់បានជោគជ័យ ប៉ុន្តែមិនអាចកត់ត្រាការលក់បានទេ។'
              : 'Payment confirmed, but stock validation blocked recording this sale.'
          );
          setPhase('error');
          return;
        }
      } finally {
        commitInProgressRef.current = false;
      }
    },
    [isKm, onConfirmed]
  );

  const triggerAutoExpiry = useCallback(() => {
    if (expiredOnceRef.current || confirmedOnceRef.current) return;
    expiredOnceRef.current = true;
    setPhase('expired');
    window.setTimeout(() => {
      onExpired();
    }, 1500);
  }, [onExpired]);

  // Reset & create a dynamic KHQR session whenever the modal opens (or retries)
  useEffect(() => {
    if (!open) return;

    confirmedOnceRef.current = false;
    expiredOnceRef.current = false;
    pollInFlightRef.current = false;
    commitInProgressRef.current = false;

    setSession(null);
    setErrorMessage(null);
    setPin('');
    setPinError(null);
    setPinSubmitting(false);
    setRemainingMs(FALLBACK_TTL_MS);

    if (!isKhqrBackendConfigured()) {
      setErrorMessage(t.sales.khqrBackendNotConfigured);
      setPhase('error');
      return;
    }

    setPhase('loading');
    const controller = new AbortController();

    void (async () => {
      try {
        const created = await createKhqrPaymentSession(
          {
            orderId,
            orderNumber,
            amountKhr,
            amountUsd,
            currency: 'KHR',
            paymentMethod,
            cashier,
            customerName,
            note,
            items,
          },
          controller.signal
        );

        if (controller.signal.aborted) return;

        setSession(created);
        const expiresAtMs = Date.parse(created.expiresAt);
        setRemainingMs(
          Number.isFinite(expiresAtMs)
            ? Math.max(0, expiresAtMs - Date.now())
            : FALLBACK_TTL_MS
        );
        setPhase('scanning');
      } catch (err) {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof PaymentApiError
            ? err.message
            : t.sales.khqrConnectionError;
        setErrorMessage(msg);
        setPhase('error');
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    open,
    attemptNonce,
    orderId,
    orderNumber,
    amountKhr,
    amountUsd,
    paymentMethod,
    cashier,
    customerName,
    note,
    items,
    t.sales.khqrBackendNotConfigured,
    t.sales.khqrConnectionError,
  ]);

  // Live 1-second 05:00 countdown timer
  useEffect(() => {
    if (!open || !session) return;
    if (phase !== 'scanning' && phase !== 'override_pin') return;

    const expiresAtMs = Date.parse(session.expiresAt);
    const targetMs = Number.isFinite(expiresAtMs) ? expiresAtMs : Date.now() + FALLBACK_TTL_MS;

    const tick = () => {
      const left = Math.max(0, targetMs - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        triggerAutoExpiry();
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [open, session, phase, triggerAutoExpiry]);

  // Background polling to GET /api/khqr/status/:orderId every 2.5 seconds
  useEffect(() => {
    if (!open || !session) return;
    if (phase !== 'scanning' && phase !== 'override_pin') return;

    const controller = new AbortController();

    const pollOnce = async () => {
      if (pollInFlightRef.current || confirmedOnceRef.current || expiredOnceRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await checkKhqrPaymentStatus(session.orderId, controller.signal);
        if (controller.signal.aborted) return;

        if (res.status === 'paid' || res.status === 'overridden') {
          await handleSettlementConfirmed({
            orderId: res.orderId,
            provider: res.provider,
            status: res.status,
            verificationMethod: res.verificationMethod,
            settledAt: res.settledAt || new Date().toISOString(),
          });
        } else if (res.status === 'expired') {
          triggerAutoExpiry();
        }
      } catch {
        // Silent retry on next 2.5s poll tick for transient network blips
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const interval = window.setInterval(() => {
      void pollOnce();
    }, POLL_INTERVAL_MS);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [open, session, phase, handleSettlementConfirmed, triggerAutoExpiry]);

  const handleSubmitOverridePin = useCallback(async () => {
    if (!session || pinSubmitting) return;
    if (pin.length < 4 || pin.length > 6) return;

    setPinError(null);
    setPinSubmitting(true);
    try {
      const res = await submitKhqrManagerOverride(session.orderId, pin);
      if (res.ok && (res.status === 'overridden' || res.status === 'paid')) {
        await handleSettlementConfirmed({
          orderId: res.orderId,
          provider: res.provider,
          status: res.status === 'overridden' ? 'overridden' : 'paid',
          verificationMethod: res.verificationMethod || 'manual_override',
          settledAt: res.settledAt || new Date().toISOString(),
        });
      }
    } catch (err) {
      setPin('');
      if (err instanceof PaymentApiError) {
        if (err.status === 429) {
          setPinError(t.sales.khqrRateLimited);
        } else if (err.status === 401) {
          setPinError(t.sales.khqrInvalidPin);
        } else if (err.status === 410) {
          triggerAutoExpiry();
        } else {
          setPinError(err.message);
        }
      } else {
        setPinError(t.sales.khqrConnectionError);
      }
    } finally {
      setPinSubmitting(false);
    }
  }, [
    session,
    pinSubmitting,
    pin,
    handleSettlementConfirmed,
    triggerAutoExpiry,
    t.sales.khqrRateLimited,
    t.sales.khqrInvalidPin,
    t.sales.khqrConnectionError,
  ]);

  // Keyboard support: Escape to cancel, digits/Backspace/Enter in PIN pad
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (phase === 'confirmed' || commitInProgressRef.current) return;
        e.preventDefault();
        if (phase === 'override_pin') {
          setPin('');
          setPinError(null);
          setPhase('scanning');
        } else {
          onCancel();
        }
        return;
      }

      if (phase === 'override_pin' && !pinSubmitting) {
        if (/^\d$/.test(e.key)) {
          e.preventDefault();
          setPinError(null);
          setPin((prev) => (prev.length < 6 ? prev + e.key : prev));
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          setPin((prev) => prev.slice(0, -1));
        } else if (e.key === 'Enter' && pin.length >= 4) {
          e.preventDefault();
          void handleSubmitOverridePin();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, phase, pin.length, pinSubmitting, onCancel, handleSubmitOverridePin]);

  if (!open) return null;

  const isUrgentCountdown = remainingMs <= 60_000;
  const canDismiss = phase !== 'confirmed' && !commitInProgressRef.current;

  return (
    <ModalPortal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="khqr-checkout-modal-title"
        onClick={(e) => {
          if (e.target === e.currentTarget && canDismiss) {
            onCancel();
          }
        }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-slate-950/45 dark:bg-black/70 backdrop-blur-sm animate-backdrop"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm bg-white dark:bg-[#111916] border border-slate-200/80 dark:border-emerald-950/60 rounded-2xl shadow-2xl overflow-hidden my-auto animate-modal"
        >
          {/* Modal Top Header */}
          <div className="px-5 py-4 border-b border-stone-200/80 dark:border-[#24352C] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold tracking-wider bg-[#E1232E] text-white">
                  KHQR
                </span>
                <h2
                  id="khqr-checkout-modal-title"
                  className="font-display text-base font-bold text-stone-900 dark:text-[#F1F5F3] truncate"
                >
                  {phase === 'override_pin' ? t.sales.khqrOverrideTitle : t.sales.khqrTitle}
                </h2>
              </div>
              <p className="text-[11px] text-stone-500 dark:text-[#94A39B] mt-0.5 truncate">
                {phase === 'override_pin'
                  ? orderNumber
                  : t.sales.khqrSubtitle}
              </p>
            </div>
            {canDismiss && (
              <button
                type="button"
                onClick={onCancel}
                aria-label={t.common.close}
                className="w-11 h-11 inline-flex items-center justify-center rounded-xl text-stone-500 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3] hover:bg-stone-100 dark:hover:bg-[#1F3028] transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Body Content */}
          <div className="p-5">
            {phase === 'loading' && (
              <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                <Loader2 className="w-8 h-8 text-[#0D5C3E] dark:text-[#10B981] animate-spin" />
                <p className="text-sm font-medium text-stone-600 dark:text-[#94A39B]">
                  {t.sales.khqrPreparing}
                </p>
              </div>
            )}

            {phase === 'scanning' && session && (
              <div className="space-y-4">
                {/* KHQR Framed Card */}
                <div className="rounded-2xl overflow-hidden border border-stone-200 dark:border-[#24352C] bg-stone-50/70 dark:bg-[#0D1411]">
                  {/* Authentic KHQR Crimson Top Strip */}
                  <div className="bg-[#E1232E] px-4 py-2.5 flex items-center justify-between text-white">
                    <span className="text-sm font-extrabold tracking-widest">KHQR</span>
                    <span className="text-[11px] font-semibold opacity-95">
                      {getProviderBadgeLabel(session.provider)}
                    </span>
                  </div>

                  {/* Exact Amount + Order Number */}
                  <div className="px-4 pt-3.5 pb-2.5 flex items-baseline justify-between gap-2 border-b border-dashed border-stone-200 dark:border-[#24352C]">
                    <div className="min-w-0">
                      <p className="font-mono-num tabular-nums text-2xl font-bold text-stone-900 dark:text-[#F1F5F3] leading-tight">
                        {formatKhr(session.amountKhr)}
                      </p>
                      <p className="font-mono-num tabular-nums text-xs font-medium text-stone-500 dark:text-[#94A39B] mt-0.5">
                        ${session.amountUsd.toFixed(2)} USD
                      </p>
                    </div>
                    <span className="font-mono-num text-[11px] font-semibold text-stone-500 dark:text-[#94A39B] shrink-0">
                      {session.orderNumber}
                    </span>
                  </div>

                  {/* Crisp High-Contrast White Quiet Zone for Instant Camera Scan */}
                  <div className="p-4 flex justify-center">
                    <div className="p-3 bg-white rounded-2xl shadow-xs border border-stone-200/80">
                      <QrMatrixSvg value={session.qrString} size={216} />
                    </div>
                  </div>
                </div>

                {/* Live Countdown + Waiting Indicator */}
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-stone-50 dark:bg-[#18251F] border border-stone-200/80 dark:border-[#24352C]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                    </span>
                    <span className="text-xs font-medium text-stone-700 dark:text-[#D5DFDA] truncate">
                      {t.sales.khqrWaiting}
                    </span>
                  </div>
                  <div
                    className={`inline-flex items-center gap-1 font-mono-num tabular-nums text-xs font-bold shrink-0 ${
                      isUrgentCountdown
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-stone-700 dark:text-[#F1F5F3]'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>{formatCountdown(remainingMs)}</span>
                  </div>
                </div>

                {/* Cancel + Subtle Manager Override Link */}
                <div className="pt-1 flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onCancel}
                    className="w-full h-11 rounded-xl text-sm font-medium border border-stone-200 dark:border-[#24352C] bg-white dark:bg-[#18251F] text-stone-700 dark:text-[#D5DFDA] hover:bg-stone-50 dark:hover:bg-[#1F3028] transition-colors"
                  >
                    {t.common.cancel}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPin('');
                      setPinError(null);
                      setPhase('override_pin');
                    }}
                    className="h-11 px-3 inline-flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3] rounded-lg transition-colors"
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.sales.khqrManagerOverride}</span>
                  </button>
                </div>
              </div>
            )}

            {phase === 'override_pin' && session && (
              <div className="space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono-num tabular-nums font-semibold text-stone-800 dark:text-[#F1F5F3]">
                      {formatKhr(session.amountKhr)} · ${session.amountUsd.toFixed(2)}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono-num tabular-nums font-semibold ${
                        isUrgentCountdown
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-stone-500 dark:text-[#94A39B]'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      {formatCountdown(remainingMs)}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500 dark:text-[#94A39B] leading-relaxed">
                    {t.sales.khqrOverrideSubtitle}
                  </p>
                </div>

                {/* 4–6 Digit Masked PIN Display */}
                <div className="flex items-center justify-center gap-2 py-2" aria-label="Manager PIN">
                  {[0, 1, 2, 3, 4, 5].map((idx) => {
                    const filled = idx < pin.length;
                    const isOptionalSlot = idx >= 4;
                    return (
                      <div
                        key={idx}
                        className={`w-10 h-11 rounded-xl border flex items-center justify-center transition-colors ${
                          filled
                            ? 'border-[#0D5C3E] dark:border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40'
                            : isOptionalSlot
                              ? 'border-dashed border-stone-200 dark:border-[#24352C] bg-stone-50/50 dark:bg-[#18251F]/40'
                              : 'border-stone-200 dark:border-[#24352C] bg-stone-50 dark:bg-[#18251F]'
                        }`}
                      >
                        {filled && (
                          <span className="w-2.5 h-2.5 rounded-full bg-[#0D5C3E] dark:bg-emerald-400" />
                        )}
                      </div>
                    );
                  })}
                </div>

                {pinError && (
                  <div
                    role="alert"
                    className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-500/40 text-xs font-medium text-red-800 dark:text-red-200 flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{pinError}</span>
                  </div>
                )}

                {/* Tactile 48px Numeric PIN Pad */}
                <div className="grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <button
                      key={digit}
                      type="button"
                      disabled={pinSubmitting || pin.length >= 6}
                      onClick={() => {
                        setPinError(null);
                        setPin((prev) => (prev.length < 6 ? prev + digit : prev));
                      }}
                      className="h-12 rounded-xl font-mono-num text-lg font-semibold text-stone-900 dark:text-[#F1F5F3] bg-stone-100/90 hover:bg-stone-200/80 dark:bg-[#18251F] dark:hover:bg-[#1F3028] border border-stone-200/70 dark:border-[#24352C] transition-all active:scale-95 disabled:opacity-45"
                    >
                      {digit}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={pinSubmitting || pin.length === 0}
                    onClick={() => {
                      setPin('');
                      setPinError(null);
                    }}
                    className="h-12 rounded-xl text-xs font-semibold text-stone-600 dark:text-[#94A39B] bg-white hover:bg-stone-100 dark:bg-[#111916] dark:hover:bg-[#1F3028] border border-stone-200 dark:border-[#24352C] transition-all active:scale-95 disabled:opacity-40"
                  >
                    {t.sales.pickerClear}
                  </button>
                  <button
                    type="button"
                    disabled={pinSubmitting || pin.length >= 6}
                    onClick={() => {
                      setPinError(null);
                      setPin((prev) => (prev.length < 6 ? prev + '0' : prev));
                    }}
                    className="h-12 rounded-xl font-mono-num text-lg font-semibold text-stone-900 dark:text-[#F1F5F3] bg-stone-100/90 hover:bg-stone-200/80 dark:bg-[#18251F] dark:hover:bg-[#1F3028] border border-stone-200/70 dark:border-[#24352C] transition-all active:scale-95 disabled:opacity-45"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    disabled={pinSubmitting || pin.length === 0}
                    onClick={() => setPin((prev) => prev.slice(0, -1))}
                    aria-label="Backspace"
                    className="h-12 rounded-xl inline-flex items-center justify-center text-stone-600 dark:text-[#94A39B] bg-white hover:bg-stone-100 dark:bg-[#111916] dark:hover:bg-[#1F3028] border border-stone-200 dark:border-[#24352C] transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Delete className="w-5 h-5" />
                  </button>
                </div>

                {/* Action Row: Back to QR + Confirm Override */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={pinSubmitting}
                    onClick={() => {
                      setPin('');
                      setPinError(null);
                      setPhase('scanning');
                    }}
                    className="h-12 px-3.5 inline-flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold border border-stone-200 dark:border-[#24352C] bg-white dark:bg-[#18251F] text-stone-700 dark:text-[#D5DFDA] hover:bg-stone-50 dark:hover:bg-[#1F3028] transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{t.sales.khqrBackToQr}</span>
                  </button>
                  <button
                    type="button"
                    disabled={pinSubmitting || pin.length < 4}
                    onClick={() => void handleSubmitOverridePin()}
                    className="h-12 flex-1 px-4 inline-flex items-center justify-center gap-2 rounded-xl text-sm font-bold text-white dark:text-[#042419] bg-[#0D5C3E] hover:bg-[#0A4A31] dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-45 disabled:cursor-not-allowed transition-all active:scale-[0.98]"
                  >
                    {pinSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-4 h-4" />
                    )}
                    <span>{t.sales.khqrOverrideConfirm}</span>
                  </button>
                </div>
              </div>
            )}

            {phase === 'confirmed' && (
              <div className="py-10 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-500/40 flex items-center justify-center text-[#0D5C3E] dark:text-[#34D399]">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-stone-900 dark:text-[#F1F5F3]">
                    {confirmedMode === 'overridden'
                      ? t.sales.khqrOverrideConfirmedTitle
                      : t.sales.khqrConfirmedTitle}
                  </h3>
                  <p className="mt-1 font-mono-num tabular-nums text-sm font-semibold text-[#0D5C3E] dark:text-[#34D399]">
                    {formatKhr(amountKhr)} · ${amountUsd.toFixed(2)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500 dark:text-[#94A39B]">
                    {t.sales.khqrConfirmedDesc}
                  </p>
                </div>
              </div>
            )}

            {phase === 'expired' && (
              <div className="py-10 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-14 h-14 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-600/40 flex items-center justify-center text-amber-700 dark:text-amber-400">
                  <Clock className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-stone-900 dark:text-[#F1F5F3]">
                    {t.sales.khqrExpiredTitle}
                  </h3>
                  <p className="mt-1 text-xs text-stone-500 dark:text-[#94A39B]">
                    {t.sales.khqrExpiredDesc}
                  </p>
                </div>
              </div>
            )}

            {phase === 'error' && (
              <div className="py-6 space-y-4 text-center">
                <div className="w-12 h-12 mx-auto rounded-full bg-red-50 dark:bg-red-950/45 border border-red-200 dark:border-red-500/40 flex items-center justify-center text-red-700 dark:text-[#F87171]">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <p className="text-sm text-stone-700 dark:text-[#D5DFDA] leading-relaxed">
                  {errorMessage || t.sales.khqrConnectionError}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onCancel}
                    className="h-11 flex-1 px-4 rounded-xl text-sm font-medium border border-stone-200 dark:border-[#24352C] bg-white dark:bg-[#18251F] text-stone-700 dark:text-[#D5DFDA] hover:bg-stone-50 dark:hover:bg-[#1F3028] transition-colors"
                  >
                    {t.common.cancel}
                  </button>
                  {isKhqrBackendConfigured() && (
                    <button
                      type="button"
                      onClick={() => setAttemptNonce((n) => n + 1)}
                      className="h-11 flex-1 px-4 inline-flex items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-white dark:text-[#042419] bg-[#0D5C3E] hover:bg-[#0A4A31] dark:bg-emerald-500 dark:hover:bg-emerald-400 transition-colors"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>{t.sales.khqrRetry}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
