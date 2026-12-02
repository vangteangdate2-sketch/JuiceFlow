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

export async function checkKhqrPaymentStatus(
  orderId: string,
  signal?: AbortSignal
): Promise<KhqrStatusResponse> {
  const url = buildApiUrl(`/api/khqr/status/${encodeURIComponent(orderId)}`);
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
