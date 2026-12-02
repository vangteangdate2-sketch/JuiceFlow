import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { KhqrOrderSnapshot, KhqrSessionRecord } from '../types';
import { computeMd5Hex } from './emvKhqr';
import type {
  KhqrProvider,
  KhqrProviderCreateResult,
  KhqrStatusCheckResult,
  WebhookVerificationResult,
} from './types';

function formatPayWayReqTime(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    String(date.getUTCFullYear()) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

function assertSafeHttpsUrl(rawUrl: string, envName: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${envName} must be a valid URL.`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`${envName} must use https://.`);
  }
  return trimmed;
}

function signPayWayHmacSha512(payload: string, apiKey: string): string {
  return createHmac('sha512', apiKey).update(payload, 'utf8').digest('base64');
}

function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

interface PayWayQrResponse {
  qrString?: string;
  abapay_deeplink?: string;
  tran_id?: string;
  status?: {
    code?: string;
    message?: string;
    tran_id?: string;
  };
}

interface PayWayCheckResponse {
  data?: {
    payment_status?: string;
    payment_status_code?: number;
    apv?: string;
    transaction_date?: string;
  };
  status?: {
    code?: string;
    message?: string;
  };
}

/**
 * ABA PayWay Merchant API Provider.
 * Signs all payloads with Base64 HMAC-SHA512 using MERCHANT_ID and MERCHANT_API_KEY,
 * supports both signed push webhooks (POST /api/khqr/webhook/aba) and check-transaction polling.
 */
export class AbaPayWayProvider implements KhqrProvider {
  readonly name = 'aba_payway' as const;

  private getConfig(): { merchantId: string; apiKey: string; baseUrl: string } {
    const merchantId = (process.env.MERCHANT_ID || '').trim();
    const apiKey = (process.env.MERCHANT_API_KEY || '').trim();
    const baseUrlRaw = (process.env.PAYWAY_BASE_URL || '').trim();

    if (!merchantId || !apiKey || !baseUrlRaw) {
      throw new Error(
        'Server misconfiguration: MERCHANT_ID, MERCHANT_API_KEY, and PAYWAY_BASE_URL are required for aba_payway.'
      );
    }

    return {
      merchantId,
      apiKey,
      baseUrl: assertSafeHttpsUrl(baseUrlRaw, 'PAYWAY_BASE_URL'),
    };
  }

  async createDynamicKhqr(order: KhqrOrderSnapshot): Promise<KhqrProviderCreateResult> {
    const { merchantId, apiKey, baseUrl } = this.getConfig();
    const reqTime = formatPayWayReqTime();
    const tranId = order.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    const amount =
      order.currency === 'USD'
        ? order.amountUsd.toFixed(2)
        : String(Math.max(1, Math.round(order.amountKhr)));
    const currency = order.currency;
    const paymentOption = 'abapay_khqr';
    const lifetime = '5';
    const qrImageTemplate = 'template3_color';

    // ABA PayWay Generate QR HMAC-SHA512 concatenated signature order
    const hashInput =
      reqTime +
      merchantId +
      tranId +
      amount +
      paymentOption +
      currency +
      lifetime +
      qrImageTemplate;
    const hash = signPayWayHmacSha512(hashInput, apiKey);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(`${baseUrl}/api/payment-gateway/v1/payments/generate-qr`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          req_time: reqTime,
          merchant_id: merchantId,
          tran_id: tranId,
          amount,
          currency,
          payment_option: paymentOption,
          lifetime: Number(lifetime),
          qr_image_template: qrImageTemplate,
          hash,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`ABA PayWay generate-qr failed with HTTP ${response.status}.`);
      }

      const data = (await response.json()) as PayWayQrResponse;
      const qrString = (data.qrString || '').trim();
      if (!qrString) {
        throw new Error(data.status?.message || 'ABA PayWay did not return a KHQR payload.');
      }

      return {
        qrString,
        qrMd5: computeMd5Hex(qrString),
        providerTxId: data.tran_id || data.status?.tran_id || tranId,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async checkTransactionStatus(session: KhqrSessionRecord): Promise<KhqrStatusCheckResult> {
    let config: { merchantId: string; apiKey: string; baseUrl: string };
    try {
      config = this.getConfig();
    } catch {
      return { paid: false };
    }

    const reqTime = formatPayWayReqTime();
    const tranId = session.providerTxId || session.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    const hash = signPayWayHmacSha512(`${reqTime}${config.merchantId}${tranId}`, config.apiKey);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(`${config.baseUrl}/api/payment-gateway/v1/payments/check-transaction-2`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          req_time: reqTime,
          merchant_id: config.merchantId,
          tran_id: tranId,
          hash,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return { paid: false };
      }

      const payload = (await response.json()) as PayWayCheckResponse;
      const isApproved =
        payload?.status?.code === '00' &&
        (payload.data?.payment_status?.toUpperCase() === 'APPROVED' ||
          payload.data?.payment_status_code === 0);

      if (!isApproved) {
        return { paid: false };
      }

      return {
        paid: true,
        providerTxId: payload.data?.apv || tranId,
        settledAt: new Date().toISOString(),
      };
    } catch {
      return { paid: false };
    } finally {
      clearTimeout(timeout);
    }
  }

  async verifyWebhookSignature(
    req: Request,
    rawBody: string
  ): Promise<WebhookVerificationResult> {
    const apiKey = (process.env.MERCHANT_API_KEY || '').trim();
    const merchantId = (process.env.MERCHANT_ID || '').trim();
    if (!apiKey || !merchantId) {
      return {
        valid: false,
        paid: false,
        reason: 'ABA PayWay webhook credentials are not configured.',
      };
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return { valid: false, paid: false, reason: 'Invalid JSON webhook payload.' };
    }

    const tranId = String(parsed.tran_id || '').trim();
    const statusRaw = parsed.status;
    const apv = String(parsed.apv || '').trim();
    const reqTime = String(parsed.req_time || '').trim();

    if (!tranId) {
      return { valid: false, paid: false, reason: 'Missing tran_id in webhook payload.' };
    }

    // Check either header HMAC-SHA512(rawBody) or PayWay body hash
    const headerSig = (
      req.headers.get('x-payway-signature') ||
      req.headers.get('x-aba-signature') ||
      ''
    ).trim();
    const bodyHash = String(parsed.hash || '').trim();

    let signatureValid = false;
    if (headerSig) {
      const expectedRaw = signPayWayHmacSha512(rawBody, apiKey);
      signatureValid = safeEqual(headerSig, expectedRaw);
    } else if (bodyHash) {
      const candidates = [
        `${tranId}${apv}${String(statusRaw ?? '')}`,
        `${reqTime}${merchantId}${tranId}`,
        `${merchantId}${tranId}${String(statusRaw ?? '')}`,
      ];
      signatureValid = candidates.some((candidate) =>
        safeEqual(bodyHash, signPayWayHmacSha512(candidate, apiKey))
      );
    }

    if (!signatureValid) {
      return { valid: false, paid: false, reason: 'Invalid ABA PayWay HMAC-SHA512 signature.' };
    }

    const isPaid =
      statusRaw === 0 ||
      statusRaw === '0' ||
      statusRaw === '00' ||
      String(statusRaw).toUpperCase() === 'APPROVED';

    return {
      valid: true,
      paid: isPaid,
      orderId: tranId,
      providerTxId: apv || tranId,
    };
  }
}
