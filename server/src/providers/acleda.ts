import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { KhqrOrderSnapshot, KhqrSessionRecord } from '../types';
import { buildDynamicKhqrPayload } from './emvKhqr';
import type {
  KhqrProvider,
  KhqrProviderCreateResult,
  KhqrStatusCheckResult,
  WebhookVerificationResult,
} from './types';

function safeEqual(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

/**
 * ACLEDA Merchant Gateway KHQR Adapter.
 * Reads ACLEDA_MERCHANT_ID, ACLEDA_API_KEY, and ACLEDA_BASE_URL from process.env
 * and is structured for direct drop-in connection to ACLEDA merchant endpoints.
 */
export class AcledaKhqrProvider implements KhqrProvider {
  readonly name = 'acleda' as const;

  async createDynamicKhqr(order: KhqrOrderSnapshot): Promise<KhqrProviderCreateResult> {
    const merchantId = (process.env.ACLEDA_MERCHANT_ID || '').trim();
    const apiKey = (process.env.ACLEDA_API_KEY || '').trim();

    if (!merchantId || !apiKey) {
      throw new Error(
        'Server misconfiguration: ACLEDA_MERCHANT_ID and ACLEDA_API_KEY are required for acleda.'
      );
    }

    const merchantName = (process.env.BAKONG_MERCHANT_NAME || 'JuiceFlow').trim();
    const merchantCity = (process.env.BAKONG_MERCHANT_CITY || 'Phnom Penh').trim();
    const amount = order.currency === 'USD' ? order.amountUsd : order.amountKhr;

    // Generate standard EMVCo KHQR payload referencing the ACLEDA merchant account ID.
    // When ACLEDA_BASE_URL is provisioned with merchant QR creation credentials,
    // this method can call ACLEDA's session/QR endpoint and return its payload.
    const accountId = merchantId.includes('@') ? merchantId : `${merchantId}@aclb`;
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
      providerTxId: order.orderId,
    };
  }

  async checkTransactionStatus(session: KhqrSessionRecord): Promise<KhqrStatusCheckResult> {
    const baseUrl = (process.env.ACLEDA_BASE_URL || '').trim().replace(/\/+$/, '');
    const merchantId = (process.env.ACLEDA_MERCHANT_ID || '').trim();
    const apiKey = (process.env.ACLEDA_API_KEY || '').trim();

    if (!baseUrl || !merchantId || !apiKey) {
      return { paid: false };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const timestamp = String(Date.now());
      const signature = createHmac('sha256', apiKey)
        .update(`${merchantId}:${session.orderId}:${timestamp}`, 'utf8')
        .digest('hex');

      const response = await fetch(`${baseUrl}/api/v1/khqr/transactions/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Acleda-Merchant-Id': merchantId,
          'X-Acleda-Timestamp': timestamp,
          'X-Acleda-Signature': signature,
        },
        body: JSON.stringify({
          merchantId,
          orderId: session.orderId,
          qrMd5: session.qrMd5,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return { paid: false };
      }

      const payload = (await response.json()) as {
        status?: string;
        transactionId?: string;
        settledAt?: string;
      };

      const isPaid =
        payload.status?.toUpperCase() === 'PAID' ||
        payload.status?.toUpperCase() === 'SUCCESS' ||
        payload.status?.toUpperCase() === 'COMPLETED';

      if (!isPaid) {
        return { paid: false };
      }

      return {
        paid: true,
        providerTxId: payload.transactionId || session.orderId,
        settledAt: payload.settledAt || new Date().toISOString(),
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
    const apiKey = (process.env.ACLEDA_API_KEY || '').trim();
    if (!apiKey) {
      return {
        valid: false,
        paid: false,
        reason: 'ACLEDA_API_KEY is not configured.',
      };
    }

    const signature = (req.headers.get('x-acleda-signature') || '').trim();
    if (!signature) {
      return { valid: false, paid: false, reason: 'Missing X-Acleda-Signature header.' };
    }

    const expectedHex = createHmac('sha256', apiKey).update(rawBody, 'utf8').digest('hex');
    if (!safeEqual(signature.toLowerCase(), expectedHex.toLowerCase())) {
      return { valid: false, paid: false, reason: 'Invalid ACLEDA webhook signature.' };
    }

    try {
      const body = JSON.parse(rawBody) as {
        orderId?: string;
        transactionId?: string;
        status?: string;
      };
      const statusUpper = String(body.status || '').toUpperCase();
      return {
        valid: true,
        paid: statusUpper === 'PAID' || statusUpper === 'SUCCESS' || statusUpper === 'COMPLETED',
        orderId: body.orderId,
        providerTxId: body.transactionId || body.orderId,
      };
    } catch {
      return { valid: false, paid: false, reason: 'Malformed JSON body.' };
    }
  }
}
