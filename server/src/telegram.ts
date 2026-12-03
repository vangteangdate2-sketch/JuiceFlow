import type { DigitalPaymentMethod, NotifySaleItem, NotifySalePayload } from './types.js';

export function escapeTelegramHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatKhr(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')} ៛`;
}

function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function formatPaymentMethodLabel(method: DigitalPaymentMethod): string {
  switch (method) {
    case 'aba':
      return 'ABA Pay';
    case 'acleda':
      return 'ACLEDA';
    case 'khqr':
    default:
      return 'KHQR';
  }
}

function formatPhnomPenhTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  const safeDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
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
    }).format(safeDate);
  } catch {
    return safeDate.toISOString();
  }
}

function formatItemLine(item: NotifySaleItem): string {
  const safeName = escapeTelegramHtml(item.name);
  const qty = Math.max(1, Math.round(item.quantity));
  const unitsPerPack = Math.max(1, Math.round(item.unitsPerPack ?? 1));
  const safeUnit = escapeTelegramHtml(item.unit?.trim() || 'pcs');
  const safePack = item.variantOrPack?.trim() ? escapeTelegramHtml(item.variantOrPack.trim()) : '';

  let detail = '';
  if (unitsPerPack > 1) {
    const totalBaseUnits = qty * unitsPerPack;
    const packDesc = safePack || `Pack ×${unitsPerPack}`;
    detail = ` (${packDesc} → ${totalBaseUnits.toLocaleString('en-US')} ${safeUnit})`;
  } else if (safePack) {
    detail = ` (${safePack})`;
  }

  const priceSuffix =
    typeof item.lineTotalKhr === 'number' && Number.isFinite(item.lineTotalKhr) && item.lineTotalKhr > 0
      ? ` — ${escapeTelegramHtml(formatKhr(item.lineTotalKhr))}`
      : '';

  return `• ${qty}× ${safeName}${detail}${priceSuffix}`;
}

export async function sendVerifiedSaleTelegramReceipt(
  payload: NotifySalePayload
): Promise<{ sent: boolean; reason?: string }> {
  // Defense-in-depth: never send Telegram receipts for cash transactions
  if (!['khqr', 'aba', 'acleda'].includes(payload.paymentMethod)) {
    return { sent: false, reason: 'non_digital_payment_method' };
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim();
  if (!botToken || !chatId) {
    return { sent: false, reason: 'telegram_not_configured' };
  }

  const cleanOrderId = payload.orderId.replace(/^#/, '');
  const methodLabel = formatPaymentMethodLabel(payload.paymentMethod);
  const timeLabel = formatPhnomPenhTime(payload.timestamp);

  const lines: string[] = [
    `✅ <b>POS SALE VERIFIED · #${escapeTelegramHtml(cleanOrderId)}</b>`,
    `Method: <b>${escapeTelegramHtml(methodLabel)}</b>`,
    `Cashier: ${escapeTelegramHtml(payload.cashierName || 'Cashier')}`,
    `Total: <b>${escapeTelegramHtml(formatKhr(payload.totalKhr))}</b> (${escapeTelegramHtml(
      formatUsd(payload.totalUsd)
    )})`,
    `Time: ${escapeTelegramHtml(timeLabel)}`,
  ];

  if (payload.items.length > 0) {
    lines.push('', '<b>Items</b>');
    const visibleItems = payload.items.slice(0, 25);
    for (const item of visibleItems) {
      lines.push(formatItemLine(item));
    }
    if (payload.items.length > visibleItems.length) {
      lines.push(`• +${payload.items.length - visibleItems.length} more item(s)`);
    }
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      console.error('[Telegram] Delivery failed:', response.status, errorText.slice(0, 200));
      return { sent: false, reason: `telegram_http_${response.status}` };
    }

    return { sent: true };
  } catch (err) {
    console.error('[Telegram] Request error:', err instanceof Error ? err.message : 'unknown');
    return { sent: false, reason: 'telegram_request_error' };
  }
}
