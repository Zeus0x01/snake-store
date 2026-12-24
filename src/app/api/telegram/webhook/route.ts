import { NextResponse } from 'next/server';
import { verifyWebhookSecret } from '@/lib/payment-telegram';
import { handleTelegramUpdate } from '@/server/payment-telegram';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY_CHARS = 1_000_000;

export async function POST(request: Request) {
  const provided = request.headers.get('x-telegram-bot-api-secret-token');
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET || '';
  if (!verifyWebhookSecret(provided, expected)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let raw = '';
  try {
    raw = await request.text();
  } catch {
    return NextResponse.json({ ok: true });
  }
  if (raw.length > MAX_BODY_CHARS) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }

  let update: unknown;
  try {
    update = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }

  try {
    await handleTelegramUpdate(update);
  } catch (error) {
    console.error('telegram webhook update failed', error instanceof Error ? error.name : 'unknown');
  }
  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: false, error: 'method not allowed' }, { status: 405 });
}
