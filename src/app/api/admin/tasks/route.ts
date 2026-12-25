import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { logActivity } from '@/lib/audit';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { hasPermission } from '@/lib/permissions';
import {
  AutomationError,
  createInternalTask,
  listInternalTasks,
  updateInternalTask,
} from '@/server/automations';

export const dynamic = 'force-dynamic';

function canRead(role: string) {
  return (
    hasPermission(role, 'operations.manage') ||
    hasPermission(role, 'orders.view') ||
    hasPermission(role, 'automation.view')
  );
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  if (!canRead(admin.role)) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  const url = new URL(request.url);
  const tasks = await listInternalTasks({
    status: url.searchParams.get('status') || '',
    limit: Number(url.searchParams.get('limit') || 100),
  });
  return NextResponse.json({ ok: true, tasks });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('operations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`tasks:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  try {
    const task = await createInternalTask(admin.id, {
      title: String(body.title || ''),
      notes: body.notes ? String(body.notes) : null,
      dueAt: body.dueAt ? String(body.dueAt) : null,
      priority: body.priority ? String(body.priority) : undefined,
      orderId: body.orderId ? String(body.orderId) : null,
    });
    return NextResponse.json({ ok: true, task }, { status: 201 });
  } catch (e) {
    if (e instanceof AutomationError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('task create failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر إنشاء المهمة' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('operations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`tasks:${admin.id}`, 120, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المهمة مطلوب' }, { status: 400 });
  try {
    const task = await updateInternalTask(admin.id, id, {
      ...(body.status !== undefined ? { status: String(body.status) } : {}),
      ...(body.title !== undefined ? { title: String(body.title) } : {}),
      ...(body.notes !== undefined ? { notes: body.notes ? String(body.notes) : null } : {}),
      ...(body.priority !== undefined ? { priority: String(body.priority) } : {}),
      ...(body.dueAt !== undefined ? { dueAt: body.dueAt ? String(body.dueAt) : null } : {}),
    });
    return NextResponse.json({ ok: true, task });
  } catch (e) {
    if (e instanceof AutomationError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error('task update failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر تحديث المهمة' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('operations.manage');
  if (!admin) return response;
  const limited = await rateLimit(`tasks-delete:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const singleId = typeof body.id === 'string' ? body.id.trim() : '';
  const ids = Array.isArray(body.ids)
    ? [...new Set(body.ids.map(String).filter(Boolean))].slice(0, 200)
    : singleId
      ? [singleId]
      : [];
  if (!ids.length) return NextResponse.json({ ok: false, error: 'معرّف المهمة مطلوب' }, { status: 400 });
  const existing = await prisma.internalTask.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } });
  const result = await prisma.internalTask.deleteMany({ where: { id: { in: ids } } });
  if (!result.count) return NextResponse.json({ ok: false, error: 'المهمة غير موجودة' }, { status: 404 });
  await logActivity({
    adminId: admin.id,
    action: 'INTERNAL_TASK_DELETED',
    resourceType: 'InternalTask',
    resourceId: ids.length === 1 ? ids[0] : null,
    summary: ids.length === 1 ? `حذف مهمة داخلية: ${existing[0]?.title || ids[0]}` : `حذف ${result.count} مهمة داخلية`,
    metadata: { ids, tasks: existing },
  });
  return NextResponse.json({ ok: true, deleted: result.count });
}
