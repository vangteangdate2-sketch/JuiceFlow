import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { KhqrOrderSnapshot, KhqrSessionRecord } from '../types';
import { buildDynamicKhqrPayload } from './emvKhqr';
import type {
  KhqrProvider,
  KhqrProviderCreateResult,
  KhqrStatusCheckResult,
  WebhookVerificationResult,
} from './types';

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

function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

interface BakongCheckResponse {
  responseCode?: number;
  responseMessage?: string;
  data?: {
    hash?: string;
    fromAccountId?: string;
    toAccountId?: string;
    currency?: string;
    amount?: number;
    acknowledgedDateMs?: number;
    createdDateMs?: number;
  } | null;
}

/**
 * NBC Bakong Open API Provider (Universal across ABA, ACLEDA, AMK, Wing & all Bakong banks).
 * Generates EMVCo-compliant dynamic KHQR + MD5 hash and polls /v1/check_transaction_by_md5.
 */
export class BakongKhqrProvider implements KhqrProvider {
  readonly name = 'bakong' as const;

  async createDynamicKhqr(order: KhqrOrderSnapshot): Promise<KhqrProviderCreateResult> {
    const accountId = (process.env.BAKONG_ACCOUNT_ID || '').trim();
    if (!accountId) {
      throw new Error('Server misconfiguration: BAKONG_ACCOUNT_ID is not set.');
    }

    const merchantName = (process.env.BAKONG_MERCHANT_NAME || 'JuiceFlow').trim();
    const merchantCity = (process.env.BAKONG_MERCHANT_CITY || 'Phnom Penh').trim();
    const amount = order.currency === 'USD' ? order.amountUsd : order.amountKhr;

    const { qrString, qrMd5 } = buildDynamicKhqrPayload({
      bakongAccountId: accountId,
      merchantName,
      merchantCity,
      currency: order.currency,
      amount,
      billNumber: order.orderNumber,
      storeLabel: merchantName,
      createdAtMs: order.createdAtMs,
      expiresAtMs: order.expiresAtMs,
    });

    return {
      qrString,
      qrMd5,
      providerTxId: qrMd5,
    };
  }

  async checkTransactionStatus(session: KhqrSessionRecord): Promise<KhqrStatusCheckResult> {
    const baseUrlRaw = (process.env.BAKONG_BASE_URL || '').trim();
    const devToken = (process.env.BAKONG_DEV_TOKEN || '').trim();

    if (!baseUrlRaw || !devToken) {
      return { paid: false };
    }

    const baseUrl = assertSafeHttpsUrl(baseUrlRaw, 'BAKONG_BASE_URL');
    const endpoint = `${baseUrl}/v1/check_transaction_by_md5`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${devToken}`,
        },
        body: JSON.stringify({ md5: session.qrMd5 }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return { paid: false };
      }

      const payload = (await response.json()) as BakongCheckResponse;
      if (payload?.responseCode !== 0 || !payload.data) {
        return { paid: false };
      }

      // Verify paid amount & currency when present in Bakong transaction payload
      const expectedCurrency = session.order.currency;
      if (
        payload.data.currency &&
        payload.data.currency.toUpperCase() !== expectedCurrency
      ) {
        return { paid: false };
      }

      if (typeof payload.data.amount === 'number' && Number.isFinite(payload.data.amount)) {
        const expectedAmount =
          expectedCurrency === 'USD' ? session.order.amountUsd : session.order.amountKhr;
        const tolerance = expectedCurrency === 'USD' ? 0.01 : 1;
        if (payload.data.amount + tolerance < expectedAmount) {
          return { paid: false };
        }
      }

      const settledMs = payload.data.acknowledgedDateMs || payload.data.createdDateMs || Date.now();
      return {
        paid: true,
        providerTxId: payload.data.hash || session.qrMd5,
        settledAt: new Date(settledMs).toISOString(),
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
    // Bakong Open API uses MD5 polling by default. If a relay webhook secret is configured,
    // verify HMAC-SHA256 strictly in constant time; otherwise reject unsigned webhook calls.
    const webhookSecret = (process.env.BAKONG_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      return {
        valid: false,
        paid: false,
        reason: 'Bakong webhook secret is not configured; use MD5 status polling.',
      };
    }

    const signature = (req.headers.get('x-bakong-signature') || '').trim();
    if (!signature) {
      return { valid: false, paid: false, reason: 'Missing signature header.' };
    }

    const expectedHex = createHmac('sha256', webhookSecret).update(rawBody, 'utf8').digest('hex');
    if (!safeEqual(signature.toLowerCase(), expectedHex.toLowerCase())) {
      return { valid: false, paid: false, reason: 'Invalid webhook signature.' };
    }

    try {
      const body = JSON.parse(rawBody) as {
        orderId?: string;
        md5?: string;
        status?: string;
        hash?: string;
      };
      return {
        valid: true,
        paid: body.status === 'paid' || body.status === 'SUCCESS',
        orderId: body.orderId || body.md5,
        providerTxId: body.hash || body.md5,
      };
    } catch {
      return { valid: false, paid: false, reason: 'Malformed JSON body.' };
    }
  }
}
