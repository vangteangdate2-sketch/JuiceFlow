import type { KhqrCreateOrderItem, PaymentMethod } from '../types';

export const SHOP_QR_STORAGE_KEY = 'juiceflow_shop_qr';

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
const ALLOWED_UPLOAD_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024; // 10 MB raw file cap before canvas resize
const MAX_QR_DIMENSION_PX = 720;

export interface NotifySalePayload {
  orderId: string;
  paymentMethod: PaymentMethod;
  totalKhr: number;
  totalUsd: number;
  cashierName: string;
  timestamp: string;
  items: KhqrCreateOrderItem[];
}

export interface NotifySaleResult {
  ok: boolean;
  sent: boolean;
  reason?: string;
}

export function getPaymentApiBaseUrl(): string {
  const raw = (import.meta.env.VITE_API_URL as string | undefined) || '';
  return raw.trim().replace(/\/+$/, '');
}

export function isValidShopQrDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 32 &&
    value.length <= 2_500_000 &&
    SAFE_IMAGE_DATA_URL_RE.test(value)
  );
}

export function getSavedShopQrImage(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SHOP_QR_STORAGE_KEY);
    if (!raw) return null;
    return isValidShopQrDataUrl(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveShopQrImage(dataUrl: string): boolean {
  if (typeof window === 'undefined' || !isValidShopQrDataUrl(dataUrl)) return false;
  try {
    window.localStorage.setItem(SHOP_QR_STORAGE_KEY, dataUrl);
    return true;
  } catch {
    return false;
  }
}

export function clearSavedShopQrImage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SHOP_QR_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

/**
 * Validates and resizes an uploaded shop counter KHQR image so it fits cleanly
 * inside localStorage while preserving sharp QR scannability.
 */
export async function processShopQrUpload(file: File): Promise<string> {
  if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.type)) {
    throw new Error('Please upload a PNG, JPG, or WebP image.');
  }
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error('Image is too large (max 10 MB).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image file.'));
    image.src = rawDataUrl;
  });

  const maxSide = Math.max(img.naturalWidth, img.naturalHeight, 1);
  const scale = maxSide > MAX_QR_DIMENSION_PX ? MAX_QR_DIMENSION_PX / maxSide : 1;
  const targetWidth = Math.max(1, Math.round(img.naturalWidth * scale));
  const targetHeight = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (isValidShopQrDataUrl(rawDataUrl)) return rawDataUrl;
    throw new Error('Image processing is not supported in this browser.');
  }

  // White backing preserves QR contrast even if the source PNG has transparency
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  // Prefer crisp PNG for QR codes if compact, otherwise fall back to high-quality JPEG
  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length <= 450_000 && isValidShopQrDataUrl(pngUrl)) {
    return pngUrl;
  }

  const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
  if (isValidShopQrDataUrl(jpegUrl)) {
    return jpegUrl;
  }

  throw new Error('Failed to encode shop KHQR image.');
}

/**
 * Best-effort background notification to the Hono backend so a verified digital sale
 * receipt is posted to the shop's Telegram group. Never fires for Cash sales.
 */
export async function notifyVerifiedSale(payload: NotifySalePayload): Promise<NotifySaleResult> {
  if (payload.paymentMethod === 'cash') {
    return { ok: false, sent: false, reason: 'cash_skipped' };
  }

  const baseUrl = getPaymentApiBaseUrl();
  if (!baseUrl) {
    return { ok: false, sent: false, reason: 'api_url_not_configured' };
  }

  try {
    const response = await fetch(`${baseUrl}/api/notify-sale`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    });

    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      sent?: boolean;
      reason?: string;
    };

    return {
      ok: response.ok && Boolean(data.ok),
      sent: Boolean(data.sent),
      reason: data.reason,
    };
  } catch {
    return { ok: false, sent: false, reason: 'network_error' };
  }
}
