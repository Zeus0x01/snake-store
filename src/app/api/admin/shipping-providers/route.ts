import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { hasPermission } from '@/lib/permissions';
import {
  OperationsError,
  deleteShippingProvider,
  listShippingProviders,
  upsertShippingProvider,
  type ShippingProviderInput,
} from '@/server/operations';

export const dynamic = 'force-dynamic';

function canRead(role: string) {
  return hasPermission(role, 'operations.manage') || hasPermission(role, 'orders.view');
}

export async function GET() {
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  if (!canRead(admin.role)) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const providers = await listShippingProviders();
  return NextResponse.json({ ok: true, providers });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('operations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`operations:providers:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const provider = await upsertShippingProvider(admin.id, {
      name: String(body.name || ''),
      code: String(body.code || ''),
      mode: body.mode === undefined ? undefined : String(body.mode),
      active: body.active === undefined ? undefined : Boolean(body.active),
      trackingUrlTemplate: body.trackingUrlTemplate === undefined || body.trackingUrlTemplate === null ? null : String(body.trackingUrlTemplate),
      apiBaseUrl: body.apiBaseUrl === undefined || body.apiBaseUrl === null ? null : String(body.apiBaseUrl),
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      apiSecret: typeof body.apiSecret === 'string' ? body.apiSecret : undefined,
      clearApiKey: Boolean(body.clearApiKey),
      clearApiSecret: Boolean(body.clearApiSecret),
      notes: body.notes === undefined || body.notes === null ? null : String(body.notes),
    });
    return NextResponse.json({ ok: true, provider }, { status: 201 });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('shipping provider create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حفظ مزود الشحن' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('operations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`operations:providers:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المزود مطلوب' }, { status: 400 });

  const existing = await listShippingProviders();
  const current = existing.find((p) => p.id === id);
  if (!current) return NextResponse.json({ ok: false, error: 'مزود الشحن غير موجود' }, { status: 404 });

  try {
    const patch: ShippingProviderInput = {
      id,
      name: body.name === undefined ? current.name : String(body.name),
      code: body.code === undefined ? current.code : String(body.code),
      mode: body.mode === undefined ? current.mode : String(body.mode),
      active: body.active === undefined ? current.active : Boolean(body.active),
      trackingUrlTemplate:
        body.trackingUrlTemplate === undefined ? current.trackingUrlTemplate : body.trackingUrlTemplate === null ? null : String(body.trackingUrlTemplate),
      apiBaseUrl: body.apiBaseUrl === undefined ? current.apiBaseUrl : body.apiBaseUrl === null ? null : String(body.apiBaseUrl),
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      apiSecret: typeof body.apiSecret === 'string' ? body.apiSecret : undefined,
      clearApiKey: Boolean(body.clearApiKey),
      clearApiSecret: Boolean(body.clearApiSecret),
      notes: body.notes === undefined ? current.notes : body.notes === null ? null : String(body.notes),
    };
    const provider = await upsertShippingProvider(admin.id, patch);
    return NextResponse.json({ ok: true, provider });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('shipping provider update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث مزود الشحن' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('operations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`operations:providers:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const url = new URL(request.url);
  const id = String(body.id || url.searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المزود مطلوب' }, { status: 400 });

  try {
    await deleteShippingProvider(admin.id, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof OperationsError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('shipping provider delete failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حذف مزود الشحن' }, { status: 500 });
  }
}
