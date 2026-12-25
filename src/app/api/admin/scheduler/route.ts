import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  SCHEDULED_TASK_STATUSES,
  SCHEDULED_TASK_TYPES,
  cancelTask,
  scheduleTask,
  validateStoreStatusPayload,
  type ScheduledTaskType,
} from '@/server/scheduler';

export const dynamic = 'force-dynamic';

function isTaskType(value: unknown): value is ScheduledTaskType {
  return typeof value === 'string' && (SCHEDULED_TASK_TYPES as string[]).includes(value);
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('scheduler.manage');
  if (!admin) return response;

  const url = new URL(request.url);
  const status = (url.searchParams.get('status') || '').trim();
  if (status && !(SCHEDULED_TASK_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ ok: false, error: 'حالة المهمة غير صالحة' }, { status: 400 });
  }

  const tasks = await prisma.scheduledTask.findMany({
    where: status ? { status } : undefined,
    orderBy: { runAt: 'asc' },
  });
  return NextResponse.json({ ok: true, tasks });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('scheduler.manage');
  if (!admin) return response;

  const limited = await rateLimit(`scheduler:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const action = String(body.action || '');

  try {
    if (action === 'create') {
      if (!isTaskType(body.type)) {
        return NextResponse.json({ ok: false, error: 'نوع المهمة غير معروف' }, { status: 400 });
      }
      const targetType = typeof body.targetType === 'string' ? body.targetType.trim() : '';
      if (!targetType || targetType.length > 80) {
        return NextResponse.json({ ok: false, error: 'نوع الهدف مطلوب' }, { status: 400 });
      }
      let targetId: string | null = null;
      if (body.targetId !== undefined && body.targetId !== null && body.targetId !== '') {
        targetId = String(body.targetId).trim();
        if (!targetId || targetId.length > 200) {
          return NextResponse.json({ ok: false, error: 'معرّف الهدف غير صالح' }, { status: 400 });
        }
      }
      let payload: Record<string, unknown> | undefined;
      if (body.payload !== undefined && body.payload !== null) {
        if (typeof body.payload !== 'object' || Array.isArray(body.payload)) {
          return NextResponse.json({ ok: false, error: 'بيانات المهمة يجب أن تكون كائن JSON' }, { status: 400 });
        }
        payload = body.payload as Record<string, unknown>;
        if (JSON.stringify(payload).length > 20_000) {
          return NextResponse.json({ ok: false, error: 'بيانات المهمة طويلة جدًا' }, { status: 400 });
        }
      }
      if (body.type === 'STORE_STATUS') {
        if (!payload) {
          return NextResponse.json(
            { ok: false, error: 'حالة المتجر المجدولة تتطلب بيانات (mode) — مثال: {"mode":"MAINTENANCE"}' },
            { status: 400 },
          );
        }
        const storeStatusError = validateStoreStatusPayload(payload);
        if (storeStatusError) {
          return NextResponse.json({ ok: false, error: storeStatusError }, { status: 400 });
        }
      }
      if (typeof body.runAt !== 'string' || !body.runAt.trim()) {
        return NextResponse.json({ ok: false, error: 'تاريخ التنفيذ مطلوب' }, { status: 400 });
      }
      const runAt = new Date(body.runAt);
      if (Number.isNaN(runAt.getTime())) {
        return NextResponse.json({ ok: false, error: 'تاريخ التنفيذ غير صالح' }, { status: 400 });
      }
      if (runAt.getTime() <= Date.now()) {
        return NextResponse.json({ ok: false, error: 'تاريخ التنفيذ يجب أن يكون في المستقبل' }, { status: 400 });
      }

      const created = await scheduleTask({
        type: body.type,
        targetType,
        targetId,
        payload,
        runAt,
        createdById: admin.id,
      });
      const task = await prisma.scheduledTask.findUnique({ where: { id: created.id } });
      await logActivity({
        adminId: admin.id,
        action: 'SCHEDULER_TASK_CREATED',
        resourceType: 'ScheduledTask',
        resourceId: created.id,
        summary: `جدولة مهمة ${body.type}`,
        metadata: { type: body.type, targetType, targetId, runAt: runAt.toISOString() },
      });
      return NextResponse.json({ ok: true, id: created.id, task }, { status: 201 });
    }

    if (action === 'cancel') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) return NextResponse.json({ ok: false, error: 'معرّف المهمة مطلوب' }, { status: 400 });
      const existing = await prisma.scheduledTask.findUnique({ where: { id } });
      if (!existing) return NextResponse.json({ ok: false, error: 'المهمة غير موجودة' }, { status: 404 });
      const cancelled = await cancelTask(id, admin.id);
      if (!cancelled) {
        return NextResponse.json({ ok: false, error: 'لا يمكن إلغاء المهمة في حالتها الحالية' }, { status: 409 });
      }
      await logActivity({
        adminId: admin.id,
        action: 'SCHEDULER_TASK_CANCELLED',
        resourceType: 'ScheduledTask',
        resourceId: id,
        summary: `إلغاء مهمة ${existing.type}`,
        metadata: { type: existing.type },
      });
      const task = await prisma.scheduledTask.findUnique({ where: { id } });
      return NextResponse.json({ ok: true, task });
    }

    if (action === 'retry') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) return NextResponse.json({ ok: false, error: 'معرّف المهمة مطلوب' }, { status: 400 });
      const existing = await prisma.scheduledTask.findUnique({ where: { id } });
      if (!existing) return NextResponse.json({ ok: false, error: 'المهمة غير موجودة' }, { status: 404 });
      if (existing.status !== 'FAILED') {
        return NextResponse.json({ ok: false, error: 'يمكن إعادة المحاولة فقط للمهام الفاشلة' }, { status: 409 });
      }
      const updated = await prisma.scheduledTask.updateMany({
        where: { id, status: 'FAILED' },
        data: {
          status: 'SCHEDULED',
          attempts: 0,
          lastError: null,
          runAt: new Date(),
          startedAt: null,
          completedAt: null,
          cancelledAt: null,
        },
      });
      if (updated.count !== 1) {
        return NextResponse.json({ ok: false, error: 'لا يمكن إعادة محاولة المهمة في حالتها الحالية' }, { status: 409 });
      }
      await logActivity({
        adminId: admin.id,
        action: 'SCHEDULER_TASK_RETRIED',
        resourceType: 'ScheduledTask',
        resourceId: id,
        summary: `إعادة محاولة مهمة ${existing.type}`,
        metadata: { type: existing.type, previousAttempts: existing.attempts },
      });
      const task = await prisma.scheduledTask.findUnique({ where: { id } });
      return NextResponse.json({ ok: true, task });
    }

    if (action === 'delete') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) return NextResponse.json({ ok: false, error: 'معرّف المهمة مطلوب' }, { status: 400 });
      const existing = await prisma.scheduledTask.findUnique({ where: { id } });
      if (!existing) return NextResponse.json({ ok: false, error: 'المهمة غير موجودة' }, { status: 404 });
      if (existing.status === 'RUNNING') {
        return NextResponse.json({ ok: false, error: 'لا يمكن حذف مهمة قيد التنفيذ الآن' }, { status: 409 });
      }
      await prisma.scheduledTask.delete({ where: { id } });
      await logActivity({
        adminId: admin.id,
        action: 'SCHEDULER_TASK_DELETED',
        resourceType: 'ScheduledTask',
        resourceId: id,
        summary: `حذف مهمة مجدولة ${existing.type} نهائيًا`,
        metadata: { type: existing.type, status: existing.status },
      });
      return NextResponse.json({ ok: true, deleted: true });
    }

    return NextResponse.json({ ok: false, error: 'إجراء غير معروف' }, { status: 400 });
  } catch (error) {
    console.error('scheduler API failed', error);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      return NextResponse.json({ ok: false, error: 'تعذّر تنفيذ العملية — تحقق من البيانات' }, { status: 400 });
    }
    return NextResponse.json({ ok: false, error: 'تعذّر تنفيذ العملية على المجدول' }, { status: 500 });
  }
}
