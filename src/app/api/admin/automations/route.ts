import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import {
  AutomationError,
  createAutomationRule,
  deleteAutomationRule,
  listAutomationRules,
  updateAutomationRule,
} from '@/server/automations';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('automation.view');
  if (!admin) return response;
  const rules = await listAutomationRules();
  return NextResponse.json({ ok: true, rules });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('automation.manage');
  if (!admin) return response;
  const limited = await rateLimit(`automations:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const rule = await createAutomationRule(admin.id, {
      name: String(body.name || ''),
      trigger: String(body.trigger || ''),
      conditions: (body.conditions && typeof body.conditions === 'object' ? body.conditions : null) as Record<string, unknown> | null,
      actions: body.actions,
      enabled: body.enabled === undefined ? true : Boolean(body.enabled),
    });
    return NextResponse.json({ ok: true, rule }, { status: 201 });
  } catch (e) {
    if (e instanceof AutomationError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('automation rule create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء قاعدة الأتمتة' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('automation.manage');
  if (!admin) return response;
  const limited = await rateLimit(`automations:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف القاعدة مطلوب' }, { status: 400 });
  try {
    const rule = await updateAutomationRule(admin.id, id, {
      ...(body.name !== undefined ? { name: String(body.name) } : {}),
      ...(body.trigger !== undefined ? { trigger: String(body.trigger) } : {}),
      ...(body.conditions !== undefined ? { conditions: (body.conditions && typeof body.conditions === 'object' ? body.conditions : null) as Record<string, unknown> | null } : {}),
      ...(body.actions !== undefined ? { actions: body.actions } : {}),
      ...(body.enabled !== undefined ? { enabled: Boolean(body.enabled) } : {}),
    });
    return NextResponse.json({ ok: true, rule });
  } catch (e) {
    if (e instanceof AutomationError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('automation rule update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث قاعدة الأتمتة' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('automation.manage');
  if (!admin) return response;
  const limited = await rateLimit(`automations:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const url = new URL(request.url);
  const id = String(body.id || url.searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف القاعدة مطلوب' }, { status: 400 });
  try {
    await deleteAutomationRule(admin.id, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof AutomationError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('automation rule delete failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر حذف قاعدة الأتمتة' }, { status: 500 });
  }
}
