import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  deleteTelegramWebhook,
  getTelegramConfig,
  getTelegramMe,
  getTelegramWebhookInfo,
  isTelegramConfigured,
  setTelegramWebhook,
  telegramBotUsername,
} from '@/server/telegram';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  const { admin, response } = await requireAdminApi('settings.manage');
  if (!admin) return response;

  const config = getTelegramConfig();
  const expectedUrl = `${config?.siteUrl || ''}/api/telegram/webhook`;
  const [me, webhook] = await Promise.all([getTelegramMe(), getTelegramWebhookInfo()]);

  return NextResponse.json({
    ok: true,
    configured: isTelegramConfigured(),
    botUsername: telegramBotUsername(),
    expectedUrl,
    me,
    webhook,
  });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('settings.manage');
  if (!admin) return response;

  if (!isTelegramConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'بوت تيليجرام غير مهيأ على السيرفر' },
      { status: 400 },
    );
  }
  const config = getTelegramConfig();
  if (!config || !config.webhookSecret) {
    return NextResponse.json({ ok: false, error: 'TELEGRAM_WEBHOOK_SECRET غير مهيأ' }, { status: 400 });
  }

  const url = `${config.siteUrl}/api/telegram/webhook`;
  const result = await setTelegramWebhook(url, config.webhookSecret);
  if (!result.ok) {
    console.error('telegram webhook registration failed', result.error || 'unknown');
    return NextResponse.json(
      { ok: false, error: result.error || 'تعذّر تسجيل Webhook تيليجرام' },
      { status: 502 },
    );
  }

  await logActivity({
    adminId: admin.id,
    action: 'TELEGRAM_WEBHOOK_REGISTERED',
    resourceType: 'Integration',
    summary: 'تسجيل Webhook بوت تيليجرام',
  });
  return NextResponse.json({ ok: true, url });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('settings.manage');
  if (!admin) return response;

  if (!isTelegramConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'بوت تيليجرام غير مهيأ على السيرفر' },
      { status: 400 },
    );
  }
  const result = await deleteTelegramWebhook();
  if (!result.ok) {
    console.error('telegram webhook deletion failed', result.error || 'unknown');
    return NextResponse.json(
      { ok: false, error: result.error || 'تعذّر حذف Webhook تيليجرام' },
      { status: 502 },
    );
  }
  await logActivity({
    adminId: admin.id,
    action: 'TELEGRAM_WEBHOOK_DELETED',
    resourceType: 'Integration',
    summary: 'حذف Webhook بوت تيليجرام',
  });
  return NextResponse.json({ ok: true });
}
