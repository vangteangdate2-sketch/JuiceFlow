import type { KhqrSessionRecord, KhqrVerificationMethod } from './types';

const SESSION_RETENTION_MS = 24 * 60 * 60 * 1000; // Retain settled/expired records for 24h audit
const MAX_STORED_SESSIONS = 5000;

const sessionsByOrderId = new Map<string, KhqrSessionRecord>();
const orderIdByMd5 = new Map<string, string>();
const orderIdByProviderTxId = new Map<string, string>();

// Rate limiting for Manager Override PIN verification
const PIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const PIN_MAX_ATTEMPTS = 5;

interface RateLimitBucket {
  failures: number;
  resetAtMs: number;
}

const pinRateLimits = new Map<string, RateLimitBucket>();

function pruneExpiredSessions(now = Date.now()): void {
  if (sessionsByOrderId.size <= MAX_STORED_SESSIONS / 2) return;
  for (const [orderId, session] of sessionsByOrderId.entries()) {
    if (now - session.order.createdAtMs > SESSION_RETENTION_MS) {
      sessionsByOrderId.delete(orderId);
      orderIdByMd5.delete(session.qrMd5);
      if (session.providerTxId) {
        orderIdByProviderTxId.delete(session.providerTxId);
      }
    }
  }
}

export function saveKhqrSession(session: KhqrSessionRecord): void {
  pruneExpiredSessions();
  sessionsByOrderId.set(session.orderId, session);
  orderIdByMd5.set(session.qrMd5, session.orderId);
  if (session.providerTxId) {
    orderIdByProviderTxId.set(session.providerTxId, session.orderId);
  }
}

export function getKhqrSession(orderId: string): KhqrSessionRecord | null {
  return sessionsByOrderId.get(orderId) || null;
}

export function findKhqrSessionByReference(ref: string): KhqrSessionRecord | null {
  const clean = ref.trim();
  if (!clean) return null;
  const direct = sessionsByOrderId.get(clean);
  if (direct) return direct;
  const byTx = orderIdByProviderTxId.get(clean);
  if (byTx) return sessionsByOrderId.get(byTx) || null;
  const byMd5 = orderIdByMd5.get(clean);
  if (byMd5) return sessionsByOrderId.get(byMd5) || null;
  return null;
}

/**
 * Checks if a pending session has crossed its 5-minute TTL and marks it expired.
 */
export function refreshSessionExpiry(session: KhqrSessionRecord, now = Date.now()): KhqrSessionRecord {
  if (session.status === 'pending' && now >= session.expiresAtMs) {
    session.status = 'expired';
  }
  return session;
}

/**
 * Idempotently transitions a session to 'paid'. Returns transitioned=true ONLY on the first settlement.
 */
export function markSessionPaid(
  session: KhqrSessionRecord,
  verificationMethod: Extract<KhqrVerificationMethod, 'webhook' | 'poll'>,
  settledAt?: string,
  providerTxId?: string
): { session: KhqrSessionRecord; transitioned: boolean } {
  if (session.status === 'paid' || session.status === 'overridden') {
    return { session, transitioned: false };
  }
  session.status = 'paid';
  session.verificationMethod = verificationMethod;
  session.settledAt = settledAt || new Date().toISOString();
  if (providerTxId) {
    session.providerTxId = providerTxId;
    orderIdByProviderTxId.set(providerTxId, session.orderId);
  }
  return { session, transitioned: true };
}

/**
 * Idempotently transitions a session to 'overridden' via Manager PIN.
 */
export function markSessionOverridden(
  session: KhqrSessionRecord
): { session: KhqrSessionRecord; transitioned: boolean } {
  if (session.status === 'overridden' || session.status === 'paid') {
    return { session, transitioned: false };
  }
  session.status = 'overridden';
  session.verificationMethod = 'manual_override';
  session.settledAt = new Date().toISOString();
  return { session, transitioned: true };
}

export function checkPinRateLimit(
  clientKey: string,
  now = Date.now()
): { allowed: boolean; retryAfterSec: number } {
  const bucket = pinRateLimits.get(clientKey);
  if (!bucket || now >= bucket.resetAtMs) {
    if (bucket) pinRateLimits.delete(clientKey);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (bucket.failures >= PIN_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.resetAtMs - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordPinFailure(clientKey: string, now = Date.now()): void {
  const existing = pinRateLimits.get(clientKey);
  if (!existing || now >= existing.resetAtMs) {
    pinRateLimits.set(clientKey, {
      failures: 1,
      resetAtMs: now + PIN_WINDOW_MS,
    });
    return;
  }
  existing.failures += 1;
}

export function clearPinFailures(clientKey: string): void {
  pinRateLimits.delete(clientKey);
}
