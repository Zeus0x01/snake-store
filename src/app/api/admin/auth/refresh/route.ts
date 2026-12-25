import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests, requestIpHash, requireMutationOrigin } from '@/lib/rate-limit';
import { MobileAuthError, refreshMobile } from '@/server/mobile-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const originError = requireMutationOrigin(request);
  if (originError) return originError;
  const ip = requestIpHash(request);
  const limited = await rateLimit(`mobile-refresh:${ip}`, 60, 15 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const result = await refreshMobile(String(body.refreshToken || ''));
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof MobileAuthError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('mobile refresh failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث الجلسة' }, { status: 500 });
  }
}
