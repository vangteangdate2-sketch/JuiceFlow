import type {
  KhqrCreateRequest,
  KhqrCreateResponse,
  KhqrOverrideResponse,
  KhqrStatusResponse,
} from '../types';

export class PaymentApiError extends Error {
  readonly status: number;
  readonly retryAfterSec?: number;

  constructor(message: string, status = 0, retryAfterSec?: number) {
    super(message);
    this.name = 'PaymentApiError';
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

/**
 * Only browser-safe public endpoint URL is read from Vite env.
 * All bank keys, Telegram tokens, and Manager PINs live strictly on the server.
 */
export function getPaymentApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_URL || '').trim();
  if (!raw) return '';
  return raw.replace(/\/+$/, '');
}

export function isKhqrBackendConfigured(): boolean {
  return getPaymentApiBaseUrl().length > 0;
}

function buildApiUrl(path: string): string {
  const base = getPaymentApiBaseUrl();
  if (!base) {
    throw new PaymentApiError(
      'Payment backend URL (VITE_API_URL) is not configured.',
      0
    );
  }
  return `${base}${path}`;
}

async function parseErrorResponse(res: Response): Promise<PaymentApiError> {
  const retryAfterRaw = res.headers.get('retry-after');
  const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : undefined;
  let message = `Request failed (HTTP ${res.status})`;
  try {
    const data = (await res.json()) as { error?: string };
    if (typeof data?.error === 'string' && data.error.trim()) {
      message = data.error.trim();
    }
  } catch {
    // Ignore non-JSON error bodies
  }
  return new PaymentApiError(
    message,
    res.status,
    Number.isFinite(retryAfterSec) ? retryAfterSec : undefined
  );
}

export async function createKhqrPaymentSession(
  payload: KhqrCreateRequest,
  signal?: AbortSignal
): Promise<KhqrCreateResponse> {
  const url = buildApiUrl('/api/khqr/create');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as KhqrCreateResponse;
}

export interface KhqrStatusRetryOptions {
  /** Maximum number of retry attempts after the initial request fails (default: 3). */
  maxRetries?: number;
  /** Initial backoff delay in milliseconds (default: 400ms). */
  baseDelayMs?: number;
  /** Maximum backoff delay cap in milliseconds (default: 4000ms). */
  maxDelayMs?: number;
  /** Random jitter ratio in [0, 0.5] applied around computed delay (default: 0.2). */
  jitterFactor?: number;
}

const DEFAULT_STATUS_RETRY: Required<KhqrStatusRetryOptions> = {
  maxRetries: 3,
  baseDelayMs: 400,
  maxDelayMs: 4000,
  jitterFactor: 0.2,
};

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

export function isTransientPaymentError(err: unknown): boolean {
  if (isAbortError(err)) return false;
  if (err instanceof PaymentApiError) {
    return RETRYABLE_HTTP_STATUSES.has(err.status);
  }
  // Fetch network errors (offline blip, DNS hiccup, connection reset, timeout)
  return err instanceof TypeError || err instanceof Error;
}

function computeBackoffDelayMs(
  attempt: number,
  options: Required<KhqrStatusRetryOptions>,
  retryAfterSec?: number
): number {
  const exponential = Math.min(options.maxDelayMs, options.baseDelayMs * Math.pow(2, attempt));
  const floorDelay =
    retryAfterSec !== undefined && Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? Math.min(options.maxDelayMs, Math.max(exponential, retryAfterSec * 1000))
      : exponential;

  const jitterRatio = Math.max(0, Math.min(0.5, options.jitterFactor));
  if (jitterRatio === 0) return Math.round(floorDelay);

  const spread = floorDelay * jitterRatio;
  const randomized = floorDelay - spread + Math.random() * spread * 2;
  return Math.max(50, Math.round(Math.min(options.maxDelayMs, randomized)));
}

function sleepWithAbort(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'));
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      window.clearTimeout(timerId);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    };

    const timerId = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function checkKhqrPaymentStatus(
  orderId: string,
  signal?: AbortSignal,
  retryOptions?: KhqrStatusRetryOptions
): Promise<KhqrStatusResponse> {
  const url = buildApiUrl(`/api/khqr/status/${encodeURIComponent(orderId)}`);
  const opts: Required<KhqrStatusRetryOptions> = {
    maxRetries: Math.max(0, Math.floor(retryOptions?.maxRetries ?? DEFAULT_STATUS_RETRY.maxRetries)),
    baseDelayMs: Math.max(50, retryOptions?.baseDelayMs ?? DEFAULT_STATUS_RETRY.baseDelayMs),
    maxDelayMs: Math.max(100, retryOptions?.maxDelayMs ?? DEFAULT_STATUS_RETRY.maxDelayMs),
    jitterFactor: retryOptions?.jitterFactor ?? DEFAULT_STATUS_RETRY.jitterFactor,
  };

  let lastError: unknown;

  for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('The operation was aborted.', 'AbortError');
    }

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal,
      });

      if (!res.ok) {
        throw await parseErrorResponse(res);
      }

      return (await res.json()) as KhqrStatusResponse;
    } catch (err) {
      lastError = err;

      if (signal?.aborted || isAbortError(err)) {
        throw err;
      }

      const canRetry = attempt < opts.maxRetries && isTransientPaymentError(err);
      if (!canRetry) {
        throw err;
      }

      const retryAfterSec = err instanceof PaymentApiError ? err.retryAfterSec : undefined;
      const delayMs = computeBackoffDelayMs(attempt, opts, retryAfterSec);
      await sleepWithAbort(delayMs, signal);
    }
  }

  throw lastError;
}

export async function submitKhqrManagerOverride(
  orderId: string,
  pin: string,
  signal?: AbortSignal
): Promise<KhqrOverrideResponse> {
  const url = buildApiUrl('/api/khqr/override');
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ orderId, pin }),
    signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as KhqrOverrideResponse;
}

/**
 * Plays a gentle, pleasant two-note confirmation chime via Web Audio API
 * when KHQR bank settlement confirms. Safely no-ops if unavailable.
 */
export function playPaymentConfirmationChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Crisp major-fifth ascending confirmation chime (E5 -> B5)
    playTone(659.25, 0, 0.22, 0.14);
    playTone(987.77, 0.12, 0.34, 0.16);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Audio playback may be blocked on muted/restricted devices
  }
}
