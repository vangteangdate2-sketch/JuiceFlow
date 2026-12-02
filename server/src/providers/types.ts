import type { KhqrOrderSnapshot, KhqrProviderName, KhqrSessionRecord } from '../types';

export interface KhqrProviderCreateResult {
  qrString: string;
  qrMd5: string;
  providerTxId?: string;
}

export interface KhqrStatusCheckResult {
  paid: boolean;
  providerTxId?: string;
  settledAt?: string;
}

export interface WebhookVerificationResult {
  valid: boolean;
  paid: boolean;
  orderId?: string;
  providerTxId?: string;
  reason?: string;
}

export interface KhqrProvider {
  readonly name: KhqrProviderName;
  createDynamicKhqr(order: KhqrOrderSnapshot): Promise<KhqrProviderCreateResult>;
  checkTransactionStatus(session: KhqrSessionRecord): Promise<KhqrStatusCheckResult>;
  verifyWebhookSignature(req: Request, rawBody: string): Promise<WebhookVerificationResult>;
}
