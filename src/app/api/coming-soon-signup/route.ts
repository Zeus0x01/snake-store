import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function validateContact(value: string): { ok: boolean; normalized: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, normalized: '' };
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (emailPattern.test(trimmed)) return { ok: true, normalized: trimmed.toLowerCase() };
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 15) return { ok: true, normalized: digits };
  return { ok: false, normalized: '' };
}

export async function POST(request: Request) {
  const limited = await rateLimit(`coming-soon-signup:${requestIpHash(request)}`, 5, 15 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const body = (await request.json().catch(() => null)) as { contact?: unknown } | null;
  const contact = typeof body?.contact === 'string' ? body.contact : '';
  const result = validateContact(contact);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: 'أدخل رقم واتساب أو إيميل صحيح' }, { status: 400 });
  }

  try {
    await prisma.comingSoonSignup.upsert({
      where: { contact: result.normalized },
      update: {},
      create: { contact: result.normalized, ipHash: requestIpHash(request) },
    });
    return NextResponse.json({ ok: true, message: 'تم التسجيل — سنخبرك أول ما نفتح' });
  } catch (error) {
    console.error('coming-soon signup failed', error);
    return NextResponse.json({ ok: false, error: 'تعذّر التسجيل — حاول مرة أخرى' }, { status: 500 });
  }
}