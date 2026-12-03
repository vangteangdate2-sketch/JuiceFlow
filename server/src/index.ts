import 'dotenv/config';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { sendVerifiedSaleTelegramReceipt } from './telegram.js';
import type { DigitalPaymentMethod, NotifySaleItem, NotifySalePayload } from './types.js';

const app = new Hono();

const PORT = Number(process.env.PORT) || 8787;
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN || 'http://localhost:3000,http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

// Bounded in-memory idempotency guard so accidental double taps don't duplicate Telegram messages
const DEDUPE_TTL_MS = 10 * 60 * 1000;
const DEDUPE_MAX_ENTRIES = 500;
const notifiedOrders = new Map<string, number>();

function isDuplicateOrder(orderId: string): boolean {
  const now = Date.now();
  for (const [id, recordedAt] of notifiedOrders.entries()) {
    if (now - recordedAt > DEDUPE_TTL_MS) {
      notifiedOrders.delete(id);
    }
  }
  if (notifiedOrders.has(orderId)) {
    return true;
  }
  if (notifiedOrders.size >= DEDUPE_MAX_ENTRIES) {
    const oldestKey = notifiedOrders.keys().next().value;
    if (oldestKey) notifiedOrders.delete(oldestKey);
  }
  notifiedOrders.set(orderId, now);
  return false;
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function normalizeDigitalMethod(raw: unknown): DigitalPaymentMethod | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'khqr') return 'khqr';
  if (cleaned === 'aba' || cleaned === 'aba_pay' || cleaned === 'aba pay') return 'aba';
  if (cleaned === 'acleda' || cleaned === 'wing') return 'acleda';
  return null;
}

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Cache-Control', 'no-store');
});

app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return '';
      return ALLOWED_ORIGINS.includes(origin) ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    maxAge: 600,
  })
);

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    mode: 'counter-verify',
  });
});

app.post('/api/notify-sale', async (c) => {
  let body: Record<string, unknown>;
  try {
    const parsed = await c.req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return c.json({ ok: false, error: 'Invalid JSON payload' }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: 'Malformed JSON body' }, 400);
  }

  const rawMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toLowerCase() : '';
  if (rawMethod === 'cash') {
    return c.json({ ok: false, error: 'Cash sales are not eligible for Telegram bank receipts' }, 400);
  }

  const paymentMethod = normalizeDigitalMethod(rawMethod);
  if (!paymentMethod) {
    return c.json({ ok: false, error: 'Unsupported paymentMethod (expected khqr, aba, or acleda)' }, 400);
  }

  const orderId = sanitizeText(body.orderId, 80);
  if (!orderId) {
    return c.json({ ok: false, error: 'Missing required orderId' }, 400);
  }

  const totalKhr = Number(body.totalKhr);
  const totalUsd = Number(body.totalUsd);
  if (!Number.isFinite(totalKhr) || totalKhr < 0 || !Number.isFinite(totalUsd) || totalUsd < 0) {
    return c.json({ ok: false, error: 'Invalid totalKhr or totalUsd' }, 400);
  }

  const cashierName = sanitizeText(body.cashierName, 80) || 'Cashier';
  const rawTimestamp = sanitizeText(body.timestamp, 64);
  const parsedTime = rawTimestamp ? new Date(rawTimestamp) : new Date();
  const timestamp = Number.isNaN(parsedTime.getTime())
    ? new Date().toISOString()
    : parsedTime.toISOString();

  const rawItems = Array.isArray(body.items) ? body.items.slice(0, 60) : [];
  const items: NotifySaleItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const name = sanitizeText(obj.name, 120);
    const quantity = Number(obj.quantity);
    if (!name || !Number.isFinite(quantity) || quantity <= 0) continue;

    const variantOrPack = sanitizeText(obj.variantOrPack, 80) || undefined;
    const unitsPerPackRaw = Number(obj.unitsPerPack);
    const unitsPerPack =
      Number.isFinite(unitsPerPackRaw) && unitsPerPackRaw >= 1
        ? Math.min(10000, Math.round(unitsPerPackRaw))
        : 1;
    const unit = sanitizeText(obj.unit, 24) || undefined;
    const lineTotalKhrRaw = Number(obj.lineTotalKhr);
    const lineTotalKhr =
      Number.isFinite(lineTotalKhrRaw) && lineTotalKhrRaw >= 0
        ? Math.round(lineTotalKhrRaw)
        : undefined;

    items.push({
      name,
      variantOrPack,
      quantity: Math.min(10000, Math.round(quantity)),
      unitsPerPack,
      unit,
      lineTotalKhr,
    });
  }

  if (isDuplicateOrder(orderId)) {
    return c.json({ ok: true, sent: false, deduplicated: true });
  }

  const payload: NotifySalePayload = {
    orderId,
    paymentMethod,
    totalKhr: Math.round(totalKhr),
    totalUsd: Math.round(totalUsd * 100) / 100,
    cashierName,
    timestamp,
    items,
  };

  const result = await sendVerifiedSaleTelegramReceipt(payload);
  return c.json({
    ok: true,
    sent: result.sent,
    ...(result.reason ? { reason: result.reason } : {}),
  });
});

serve({ fetch: app.fetch, port: PORT }, (info: { port: number }) => {
  console.log(`JuiceFlow Counter-Verify API listening on http://localhost:${info.port}`);
});
