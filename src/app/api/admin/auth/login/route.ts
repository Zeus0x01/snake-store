import { NextResponse } from 'next/server';
import { rateLimit, tooManyRequests, requestIpHash, requireMutationOrigin } from '@/lib/rate-limit';
import { MobileAuthError, loginMobile } from '@/server/mobile-auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const originError = requireMutationOrigin(request);
  if (originError) return originError;
  const ip = requestIpHash(request);
  const limited = await rateLimit(`mobile-login:${ip}`, 10, 15 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const result = await loginMobile({
      email: String(body.email || ''),
      password: String(body.password || ''),
      deviceId: typeof body.deviceId === 'string' ? body.deviceId : undefined,
      deviceName: typeof body.deviceName === 'string' ? body.deviceName : undefined,
      platform: typeof body.platform === 'string' ? body.platform : undefined,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion : undefined,
      request,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    if (e instanceof MobileAuthError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('mobile login failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تسجيل الدخول' }, { status: 500 });
  }
}
