import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { rateLimit, requestIpHash, tooManyRequests } from '@/lib/rate-limit';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  const limited = await rateLimit(`newsletter:${requestIpHash(request)}`, 30, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as { email?: string; company?: string };

  // honeypot: bots fill the hidden field — pretend success
  if (body.company) {
    return NextResponse.json({ ok: true });
  }

  const email = (typeof body.email === 'string' ? body.email : '').trim().toLowerCase();
  if (email.length > 160 || !EMAIL.test(email)) {
    return NextResponse.json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح' }, { status: 400 });
  }

  try {
    await prisma.newsletter.upsert({
      where: { email },
      update: {},
      create: { email },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('newsletter subscribe failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر الاشتراك حاليًا — يرجى المحاولة مرة أخرى' }, { status: 500 });
  }
}
