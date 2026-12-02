export type KhqrProviderName = 'bakong' | 'aba_payway' | 'acleda';

export type KhqrCurrency = 'KHR' | 'USD';

export type KhqrSessionStatus = 'pending' | 'paid' | 'expired' | 'overridden';

export type KhqrVerificationMethod = 'webhook' | 'poll' | 'manual_override' | null;

export interface KhqrOrderItem {
  name: string;
  variantOrPack?: string;
  quantity: number;
  unitsPerPack?: number;
  unit?: string;
  lineTotalKhr: number;
}

export interface KhqrOrderSnapshot {
  orderId: string;
  orderNumber: string;
  amountKhr: number;
  amountUsd: number;
  currency: KhqrCurrency;
  paymentMethod: string;
  cashier: string;
  customerName?: string;
  note?: string;
  items: KhqrOrderItem[];
  createdAtMs: number;
  expiresAtMs: number;
}

export interface KhqrSessionRecord {
  orderId: string;
  orderNumber: string;
  provider: KhqrProviderName;
  status: KhqrSessionStatus;
  verificationMethod: KhqrVerificationMethod;
  qrString: string;
  qrMd5: string;
  providerTxId?: string;
  order: KhqrOrderSnapshot;
  createdAt: string;
  expiresAt: string;
  expiresAtMs: number;
  settledAt: string | null;
  telegramSent: boolean;
}
