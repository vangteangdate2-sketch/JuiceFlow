import type { KhqrSessionRecord } from './types';

function escapeTelegramHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatKhrAmount(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ៛`;
}

function formatUsdAmount(amount: number): string {
  return `$${Number(amount).toFixed(2)}`;
}

function formatPhnomPenhTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Phnom_Penh',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatProviderLabel(provider: KhqrSessionRecord['provider']): string {
  if (provider === 'aba_payway') return 'ABA PayWay (KHQR)';
  if (provider === 'acleda') return 'ACLEDA (KHQR)';
  return 'Bakong Open API (KHQR)';
}

/**
 * Server-side Telegram payment notification engine.
 * Strictly for digital KHQR transfers (never Cash). Sends at most once per session.
 */
export async function sendKhqrTelegramAlert(session: KhqrSessionRecord): Promise<boolean> {
  // Never send Telegram notifications for Cash or duplicate triggers
  if (session.telegramSent) return false;
  if (session.order.paymentMethod.toLowerCase() === 'cash') return false;
  if (session.status !== 'paid' && session.status !== 'overridden') return false;

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!botToken || !chatId) {
    return false;
  }

  // Mark sent optimistically before awaiting network to prevent concurrent double alerts
  session.telegramSent = true;

  const isOverride = session.status === 'overridden';
  const headline = isOverride
    ? '⚠️ <b>KHQR PAYMENT MANUAL OVERRIDE</b>'
    : '✅ <b>KHQR PAYMENT CONFIRMED (AUTO)</b>';

  const verificationLabel =
    session.verificationMethod === 'webhook'
      ? 'Signed Bank Webhook'
      : session.verificationMethod === 'poll'
        ? 'Bank API Auto-Verification'
        : 'Manager PIN Override';

  const itemLines = session.order.items.map((item) => {
    const label = escapeTelegramHtml(item.name);
    const variantPart = item.variantOrPack
      ? ` (${escapeTelegramHtml(item.variantOrPack)})`
      : '';
    const baseUnitsPart =
      item.unitsPerPack && item.unitsPerPack > 1
        ? ` → ${item.quantity * item.unitsPerPack} ${escapeTelegramHtml(item.unit || 'pcs')}`
        : '';
    return `• ${item.quantity}× ${label}${variantPart}${baseUnitsPart} — ${formatKhrAmount(item.lineTotalKhr)}`;
  });

  const lines = [
    headline,
    '',
    `<b>Order:</b> <code>${escapeTelegramHtml(session.orderNumber)}</code> (<code>${escapeTelegramHtml(session.orderId)}</code>)`,
    `<b>Provider:</b> ${escapeTelegramHtml(formatProviderLabel(session.provider))}`,
    `<b>Verification:</b> ${escapeTelegramHtml(verificationLabel)}`,
    `<b>Total:</b> <b>${formatKhrAmount(session.order.amountKhr)}</b> (${formatUsdAmount(session.order.amountUsd)})`,
    `<b>Cashier:</b> ${escapeTelegramHtml(session.order.cashier)}`,
    `<b>Time (ICT):</b> ${escapeTelegramHtml(formatPhnomPenhTimestamp(session.settledAt || new Date().toISOString()))}`,
  ];

  if (session.order.customerName?.trim()) {
    lines.push(`<b>Customer:</b> ${escapeTelegramHtml(session.order.customerName.trim())}`);
  }
  if (session.order.note?.trim()) {
    lines.push(`<b>Note:</b> ${escapeTelegramHtml(session.order.note.trim())}`);
  }

  if (itemLines.length > 0) {
    lines.push('', '<b>Items:</b>', ...itemLines);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      session.telegramSent = false;
      return false;
    }

    return true;
  } catch {
    session.telegramSent = false;
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
