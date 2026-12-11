import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: Request) {
  let body: { email?: string; company?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'بيانات مش صحيحة' }, { status: 400 });
  }

  // honeypot: bots fill the hidden field — pretend success
  if (body.company) {
    return NextResponse.json({ ok: true });
  }

  const email = (body.email || '').trim().toLowerCase();
  if (!EMAIL.test(email)) {
    return NextResponse.json({ ok: false, error: 'اكتب إيميل صحيح' }, { status: 400 });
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
    return NextResponse.json({ ok: false, error: 'حصلت مشكلة — جرّب تاني' }, { status: 500 });
  }
}
