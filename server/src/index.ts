import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  getActiveKhqrProvider,
  getKhqrProviderByName,
  getKhqrProviderBySlug,
  resolveConfiguredProviderName,
} from './providers';
import {
  checkPinRateLimit,
  clearPinFailures,
  findKhqrSessionByReference,
  getKhqrSession,
  markSessionOverridden,
  markSessionPaid,
  recordPinFailure,
  refreshSessionExpiry,
  saveKhqrSession,
} from './store';
import { sendKhqrTelegramAlert } from './telegram';
import type { KhqrCurrency, KhqrOrderItem, KhqrOrderSnapshot, KhqrSessionRecord } from './types';

const SESSION_TTL_MS = 5 * 60 * 1000; // 5 minutes
const ORDER_ID_PATTERN = /^[a-zA-Z0-9_-]{3,80}$/;
const PIN_PATTERN = /^\d{4,6}$/;

function parseAllowedOrigins(): string[] {
  const raw = (process.env.ALLOWED_ORIGIN || '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o.length > 0 && o !== '*');
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

function safePinCompare(providedPin: string, configuredPin: string): boolean {
  const hashA = createHash('sha256').update(providedPin, 'utf8').digest();
  const hashB = createHash('sha256').update(configuredPin, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

function sanitizeText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen) || fallback;
}

function validateItems(rawItems: unknown): KhqrOrderItem[] {
  if (!Array.isArray(rawItems)) return [];
  const valid: KhqrOrderItem[] = [];
  for (const entry of rawItems.slice(0, 60)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name = sanitizeText(obj.name, 100);
    const quantity = Number(obj.quantity);
    const lineTotalKhr = Number(obj.lineTotalKhr);
    if (!name || !Number.isFinite(quantity) || quantity <= 0 || quantity > 10000) continue;
    if (!Number.isFinite(lineTotalKhr) || lineTotalKhr < 0 || lineTotalKhr > 1_000_000_000) continue;

    const unitsPerPackRaw = Number(obj.unitsPerPack);
    valid.push({
      name,
      variantOrPack: sanitizeText(obj.variantOrPack, 80) || undefined,
      quantity: Math.round(quantity),
      unitsPerPack:
        Number.isFinite(unitsPerPackRaw) && unitsPerPackRaw >= 1
          ? Math.round(unitsPerPackRaw)
          : undefined,
      unit: sanitizeText(obj.unit, 16) || undefined,
      lineTotalKhr: Math.round(lineTotalKhr),
    });
  }
  return valid;
}

export const app = new Hono();

// Strict security headers on every response
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  if (c.req.path.startsWith('/api/khqr/')) {
    c.header('Cache-Control', 'no-store');
  }
});

// Strict CORS limited strictly to process.env.ALLOWED_ORIGIN (never wildcard '*')
app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      const allowed = parseAllowedOrigins();
      if (!origin || allowed.length === 0) return '';
      const normalized = origin.trim().replace(/\/+$/, '');
      return allowed.includes(normalized) ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Accept'],
    maxAge: 600,
  })
);

app.use(
  '/health',
  cors({
    origin: (origin) => {
      const allowed = parseAllowedOrigins();
      if (!origin || allowed.length === 0) return '';
      const normalized = origin.trim().replace(/\/+$/, '');
      return allowed.includes(normalized) ? origin : '';
    },
    allowMethods: ['GET', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    maxAge: 600,
  })
);

// 1. Health Endpoint
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    provider: resolveConfiguredProviderName(),
  });
});

// 2. Create Dynamic KHQR Payment Session (5-minute TTL)
app.post('/api/khqr/create', async (c) => {
  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const rawOrderId = sanitizeText(body.orderId, 80);
  const orderId = rawOrderId || `khqr_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  if (!ORDER_ID_PATTERN.test(orderId)) {
    return c.json({ error: 'Invalid orderId format.' }, 400);
  }

  const paymentMethod = sanitizeText(body.paymentMethod, 32, 'khqr').toLowerCase();
  if (paymentMethod === 'cash') {
    return c.json({ error: 'KHQR sessions are only available for digital payments.' }, 400);
  }

  const amountKhr = Math.round(Number(body.amountKhr));
  const amountUsd = Math.round(Number(body.amountUsd) * 100) / 100;
  if (!Number.isFinite(amountKhr) || amountKhr <= 0 || amountKhr > 1_000_000_000) {
    return c.json({ error: 'amountKhr must be a positive number.' }, 400);
  }
  if (!Number.isFinite(amountUsd) || amountUsd <= 0 || amountUsd > 250_000) {
    return c.json({ error: 'amountUsd must be a positive number.' }, 400);
  }

  const currencyRaw = sanitizeText(body.currency, 8, 'KHR').toUpperCase();
  const currency: KhqrCurrency = currencyRaw === 'USD' ? 'USD' : 'KHR';

  const orderNumber = sanitizeText(body.orderNumber, 32, orderId.slice(0, 16).toUpperCase());
  const cashier = sanitizeText(body.cashier, 80, 'Cashier');
  const customerName = sanitizeText(body.customerName, 80) || undefined;
  const note = sanitizeText(body.note, 200) || undefined;
  const items = validateItems(body.items);

  // Return existing active pending session idempotently if created with the same orderId
  const existing = getKhqrSession(orderId);
  if (existing) {
    refreshSessionExpiry(existing);
    if (existing.status === 'pending' && existing.order.amountKhr === amountKhr) {
      return c.json({
        orderId: existing.orderId,
        orderNumber: existing.orderNumber,
        provider: existing.provider,
        status: existing.status,
        qrString: existing.qrString,
        qrMd5: existing.qrMd5,
        amountKhr: existing.order.amountKhr,
        amountUsd: existing.order.amountUsd,
        currency: existing.order.currency,
        expiresAt: existing.expiresAt,
      });
    }
  }

  const nowMs = Date.now();
  const expiresAtMs = nowMs + SESSION_TTL_MS;

  const orderSnapshot: KhqrOrderSnapshot = {
    orderId,
    orderNumber,
    amountKhr,
    amountUsd,
    currency,
    paymentMethod,
    cashier,
    customerName,
    note,
    items,
    createdAtMs: nowMs,
    expiresAtMs,
  };

  const provider = getActiveKhqrProvider();
  try {
    const generated = await provider.createDynamicKhqr(orderSnapshot);
    const session: KhqrSessionRecord = {
      orderId,
      orderNumber,
      provider: provider.name,
      status: 'pending',
      verificationMethod: null,
      qrString: generated.qrString,
      qrMd5: generated.qrMd5,
      providerTxId: generated.providerTxId,
      order: orderSnapshot,
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      settledAt: null,
      telegramSent: false,
    };

    saveKhqrSession(session);

    return c.json(
      {
        orderId: session.orderId,
        orderNumber: session.orderNumber,
        provider: session.provider,
        status: session.status,
        qrString: session.qrString,
        qrMd5: session.qrMd5,
        amountKhr: session.order.amountKhr,
        amountUsd: session.order.amountUsd,
        currency: session.order.currency,
        expiresAt: session.expiresAt,
      },
      201
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to initialize KHQR payment session.';
    const statusCode = message.toLowerCase().includes('misconfiguration') ? 503 : 502;
    return c.json({ error: message }, statusCode);
  }
});

// 3. Poll Session Status (triggers active provider check when still pending)
app.get('/api/khqr/status/:orderId', async (c) => {
  const orderId = c.req.param('orderId').trim();
  if (!ORDER_ID_PATTERN.test(orderId)) {
    return c.json({ error: 'Invalid orderId.' }, 400);
  }

  const session = getKhqrSession(orderId);
  if (!session) {
    return c.json({ error: 'Payment session not found.' }, 404);
  }

  refreshSessionExpiry(session);

  if (session.status === 'pending') {
    const provider = getKhqrProviderByName(session.provider);
    const check = await provider.checkTransactionStatus(session);
    if (check.paid) {
      const { transitioned } = markSessionPaid(
        session,
        'poll',
        check.settledAt,
        check.providerTxId
      );
      if (transitioned) {
        void sendKhqrTelegramAlert(session);
      }
    }
  }

  return c.json({
    orderId: session.orderId,
    provider: session.provider,
    status: session.status,
    settledAt: session.settledAt,
    verificationMethod: session.verificationMethod,
    expiresAt: session.expiresAt,
  });
});

// 4. Signed Bank Webhook Receiver (e.g. POST /api/khqr/webhook/aba)
app.post('/api/khqr/webhook/:provider', async (c) => {
  const slug = c.req.param('provider');
  const provider = getKhqrProviderBySlug(slug);
  if (!provider) {
    return c.json({ error: 'Unsupported webhook provider.' }, 404);
  }

  const rawBody = await c.req.text();
  if (!rawBody || rawBody.length > 100_000) {
    return c.json({ error: 'Invalid webhook payload size.' }, 400);
  }

  const verification = await provider.verifyWebhookSignature(c.req.raw, rawBody);
  if (!verification.valid) {
    return c.json({ error: verification.reason || 'Invalid webhook signature.' }, 401);
  }

  if (!verification.paid || !verification.orderId) {
    return c.json({ ok: true, ignored: true });
  }

  const session = findKhqrSessionByReference(verification.orderId);
  if (!session) {
    return c.json({ ok: true, matched: false });
  }

  const { transitioned } = markSessionPaid(
    session,
    'webhook',
    new Date().toISOString(),
    verification.providerTxId
  );

  if (transitioned) {
    void sendKhqrTelegramAlert(session);
  }

  return c.json({
    ok: true,
    orderId: session.orderId,
    status: session.status,
  });
});

// 5. Rate-Limited Manager Override Endpoint (PIN strictly verified server-side)
app.post('/api/khqr/override', async (c) => {
  const configuredPin = (process.env.MANAGER_OVERRIDE_PIN || '').trim();
  if (!configuredPin || !PIN_PATTERN.test(configuredPin)) {
    return c.json(
      { error: 'Manager Override PIN is not configured on the server.' },
      503
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON request body.' }, 400);
  }

  const orderId = sanitizeText(body.orderId, 80);
  const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

  if (!ORDER_ID_PATTERN.test(orderId)) {
    return c.json({ error: 'Invalid orderId.' }, 400);
  }
  if (!PIN_PATTERN.test(pin)) {
    return c.json({ error: 'PIN must be 4 to 6 digits.' }, 400);
  }

  const ipKey = `ip:${getClientIp(c.req.raw)}`;
  const orderKey = `order:${orderId}`;

  const ipLimit = checkPinRateLimit(ipKey);
  if (!ipLimit.allowed) {
    c.header('Retry-After', String(ipLimit.retryAfterSec));
    return c.json(
      { error: 'Too many failed PIN attempts. Please wait and try again.' },
      429
    );
  }

  const orderLimit = checkPinRateLimit(orderKey);
  if (!orderLimit.allowed) {
    c.header('Retry-After', String(orderLimit.retryAfterSec));
    return c.json(
      { error: 'Too many failed PIN attempts for this order. Please wait and try again.' },
      429
    );
  }

  const session = getKhqrSession(orderId);
  if (!session) {
    return c.json({ error: 'Payment session not found.' }, 404);
  }

  refreshSessionExpiry(session);
  if (session.status === 'expired') {
    return c.json({ error: 'Payment session has expired. Create a new QR code.' }, 410);
  }

  if (!safePinCompare(pin, configuredPin)) {
    recordPinFailure(ipKey);
    recordPinFailure(orderKey);
    return c.json({ error: 'Invalid Manager PIN.' }, 401);
  }

  clearPinFailures(ipKey);
  clearPinFailures(orderKey);

  const { transitioned } = markSessionOverridden(session);
  if (transitioned) {
    void sendKhqrTelegramAlert(session);
  }

  return c.json({
    ok: true,
    orderId: session.orderId,
    provider: session.provider,
    status: session.status,
    settledAt: session.settledAt,
    verificationMethod: session.verificationMethod,
  });
});

const port = Number(process.env.PORT) || 8787;

export default {
  port,
  fetch: app.fetch,
};
