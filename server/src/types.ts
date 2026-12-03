export type DigitalPaymentMethod = 'khqr' | 'aba' | 'acleda';

export interface NotifySaleItem {
  name: string;
  variantOrPack?: string;
  quantity: number;
  unitsPerPack?: number;
  unit?: string;
  lineTotalKhr?: number;
}

export interface NotifySalePayload {
  orderId: string;
  paymentMethod: DigitalPaymentMethod;
  totalKhr: number;
  totalUsd: number;
  cashierName: string;
  timestamp: string;
  items: NotifySaleItem[];
}
