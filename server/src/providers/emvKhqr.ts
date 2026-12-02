import { createHash } from 'node:crypto';
import type { KhqrCurrency } from '../types';

export interface BuildDynamicKhqrInput {
  bakongAccountId: string;
  merchantName: string;
  merchantCity: string;
  currency: KhqrCurrency;
  amount: number;
  billNumber: string;
  storeLabel?: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface BuiltDynamicKhqr {
  qrString: string;
  qrMd5: string;
}

function sanitizeAscii(raw: string, maxLen: number, fallback: string): string {
  const cleaned = raw
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

function tlv(tag: string, value: string): string {
  const byteLen = Buffer.byteLength(value, 'utf8');
  if (byteLen > 99) {
    throw new Error(`EMVCo TLV tag ${tag} exceeds 99 bytes.`);
  }
  return `${tag}${String(byteLen).padStart(2, '0')}${value}`;
}

/**
 * Standard EMVCo CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF).
 */
export function computeEmvCrc16(payload: string): string {
  const bytes = Buffer.from(payload, 'utf8');
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function computeMd5Hex(input: string): string {
  return createHash('md5').update(input, 'utf8').digest('hex');
}

/**
 * Generates an EMVCo / NBC KHQR-compliant dynamic QR string locked to the exact
 * KHR or USD transaction amount with creation/expiration timestamps and CRC-16.
 */
export function buildDynamicKhqrPayload(input: BuildDynamicKhqrInput): BuiltDynamicKhqr {
  const accountId = sanitizeAscii(input.bakongAccountId, 32, '');
  if (!accountId) {
    throw new Error('KHQR merchant account ID is not configured.');
  }

  const merchantName = sanitizeAscii(input.merchantName, 25, 'JuiceFlow');
  const merchantCity = sanitizeAscii(input.merchantCity, 15, 'Phnom Penh');
  const billNumber = sanitizeAscii(input.billNumber, 25, 'ORDER');
  const storeLabel = sanitizeAscii(input.storeLabel || merchantName, 25, merchantName);

  const currencyCode = input.currency === 'USD' ? '840' : '116';
  const formattedAmount =
    input.currency === 'USD'
      ? Math.max(0.01, Number(input.amount)).toFixed(2)
      : String(Math.max(1, Math.round(Number(input.amount))));

  // Tag 29: Individual Bakong Merchant Account Information
  const merchantAccountInfo = tlv('00', accountId);

  // Tag 62: Additional Data Field Template (Bill Number + Store Label)
  const additionalData = tlv('01', billNumber) + tlv('03', storeLabel);

  // Tag 99: Dynamic KHQR Creation & Expiration Timestamps (epoch ms)
  const timestampTemplate =
    tlv('00', String(Math.floor(input.createdAtMs))) +
    tlv('01', String(Math.floor(input.expiresAtMs)));

  const bodyWithoutCrc =
    tlv('00', '01') + // Payload Format Indicator
    tlv('01', '12') + // Point of Initiation Method: Dynamic QR
    tlv('29', merchantAccountInfo) +
    tlv('52', '5999') + // Merchant Category Code
    tlv('53', currencyCode) + // Transaction Currency (116 = KHR, 840 = USD)
    tlv('54', formattedAmount) + // Locked exact transaction amount
    tlv('58', 'KH') + // Country Code
    tlv('59', merchantName) +
    tlv('60', merchantCity) +
    tlv('62', additionalData) +
    tlv('99', timestampTemplate) +
    '6304';

  const crc = computeEmvCrc16(bodyWithoutCrc);
  const qrString = `${bodyWithoutCrc}${crc}`;
  const qrMd5 = computeMd5Hex(qrString);

  return { qrString, qrMd5 };
}
