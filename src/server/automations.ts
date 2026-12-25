import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import {
  AUTOMATION_ACTIONS,
  AUTOMATION_TRIGGERS,
  automationDedupeKey,
  deriveEventKey,
  matchesAutomationConditions,
  validateAutomationRule,
  type AutomationAction,
} from '@/lib/automations';
import { createNotification } from '@/server/notifications';

export class AutomationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function cleanActions(raw: unknown): AutomationAction[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a): a is Record<string, unknown> => isPlainObject(a) && (AUTOMATION_ACTIONS as readonly string[]).includes(String(a.type || '')))
    .map((a) => ({
      type: String(a.type) as AutomationAction['type'],
      title: typeof a.title === 'string' ? a.title.slice(0, 160) : undefined,
      body: typeof a.body === 'string' ? a.body.slice(0, 1000) : undefined,
      message: typeof a.message === 'string' ? a.message.slice(0, 1000) : undefined,
      sectionKey: typeof a.sectionKey === 'string' ? a.sectionKey.slice(0, 120) : undefined,
      subtitle: typeof a.subtitle === 'string' ? a.subtitle.slice(0, 300) : undefined,
      visible: typeof a.visible === 'boolean' ? a.visible : undefined,
      dropId: typeof a.dropId === 'string' ? a.dropId.slice(0, 120) : undefined,
      threshold: typeof a.threshold === 'number' && Number.isFinite(a.threshold) ? a.threshold : undefined,
      notes: typeof a.notes === 'string' ? a.notes.slice(0, 2000) : undefined,
      dueInHours: typeof a.dueInHours === 'number' && Number.isFinite(a.dueInHours) ? a.dueInHours : undefined,
    }));
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

export async function listAutomationRules() {
  const rules = await prisma.automationRule.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { runs: true } } },
  });
  const lastRuns = await prisma.automationRun.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: { ruleId: true, status: true, createdAt: true, error: true },
  });
  const lastByRule = new Map<string, { status: string; createdAt: Date; error: string | null }>();
  for (const run of lastRuns) {
    if (!lastByRule.has(run.ruleId)) lastByRule.set(run.ruleId, run);
  }
  return rules.map((r) => ({
    ...r,
    runCount: r._count.runs,
    lastRun: lastByRule.get(r.id) || null,
  }));
}

export type AutomationRuleInput = {
  name: string;
  trigger: string;
  conditions?: Record<string, unknown> | null;
  actions: unknown;
  enabled?: boolean;
};

export async function createAutomationRule(adminId: string, input: AutomationRuleInput) {
  const check = validateAutomationRule({ name: input.name, trigger: input.trigger, conditions: input.conditions, actions: input.actions });
  if (!check.ok) throw new AutomationError(check.error || 'بيانات الأتمتة غير صالحة');
  const rule = await prisma.automationRule.create({
    data: {
      name: String(input.name).trim().slice(0, 100),
      trigger: String(input.trigger).trim(),
      conditions: (input.conditions || undefined) as never,
      actions: cleanActions(input.actions) as never,
      enabled: input.enabled === undefined ? true : Boolean(input.enabled),
      createdById: adminId,
    },
  });
  await logActivity({
    adminId,
    action: 'AUTOMATION_RULE_CREATED',
    resourceType: 'AutomationRule',
    resourceId: rule.id,
    summary: `إنشاء أتمتة «${rule.name}»`,
    metadata: { trigger: rule.trigger, enabled: rule.enabled },
  });
  return rule;
}

export async function updateAutomationRule(
  adminId: string,
  id: string,
  input: Partial<AutomationRuleInput> & { enabled?: boolean },
) {
  const existing = await prisma.automationRule.findUnique({ where: { id } });
  if (!existing) throw new AutomationError('قاعدة الأتمتة غير موجودة', 404);

  const merged = {
    name: input.name === undefined ? existing.name : input.name,
    trigger: input.trigger === undefined ? existing.trigger : input.trigger,
    conditions: input.conditions === undefined ? (existing.conditions as Record<string, unknown> | null) : input.conditions,
    actions: input.actions === undefined ? existing.actions : input.actions,
  };
  const check = validateAutomationRule(merged);
  if (!check.ok) throw new AutomationError(check.error || 'بيانات الأتمتة غير صالحة');

  const data: Prisma.AutomationRuleUpdateInput = {
    name: String(merged.name).trim().slice(0, 100),
    trigger: String(merged.trigger).trim(),
    conditions: (merged.conditions || undefined) as never,
    actions: cleanActions(merged.actions) as never,
  };
  if (input.enabled !== undefined) data.enabled = Boolean(input.enabled);

  const updated = await prisma.automationRule.update({ where: { id }, data });
  await logActivity({
    adminId,
    action: input.enabled !== undefined && input.name === undefined && input.trigger === undefined && input.actions === undefined
      ? 'AUTOMATION_RULE_TOGGLED'
      : 'AUTOMATION_RULE_UPDATED',
    resourceType: 'AutomationRule',
    resourceId: id,
    summary: `تحديث أتمتة «${updated.name}»`,
    metadata: { trigger: updated.trigger, enabled: updated.enabled },
  });
  return updated;
}

export async function deleteAutomationRule(adminId: string, id: string) {
  const existing = await prisma.automationRule.findUnique({
    where: { id },
    select: { id: true, name: true, _count: { select: { runs: true } } },
  });
  if (!existing) throw new AutomationError('قاعدة الأتمتة غير موجودة', 404);
  if (existing._count.runs > 0) {
    throw new AutomationError('لا يمكن حذف أتمتة لها سجل تنفيذ — عطّلها بدلًا من ذلك', 409);
  }
  await prisma.automationRule.delete({ where: { id } });
  await logActivity({
    adminId,
    action: 'AUTOMATION_RULE_DELETED',
    resourceType: 'AutomationRule',
    resourceId: id,
    summary: `حذف أتمتة «${existing.name}»`,
    metadata: { ruleId: id },
  });
}

export async function listAutomationRuns(filters?: { ruleId?: string; status?: string; limit?: number }) {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(filters?.limit || 40)) || 40));
  const status = filters?.status ? String(filters.status).trim().toUpperCase() : '';
  return prisma.automationRun.findMany({
    where: {
      ...(filters?.ruleId ? { ruleId: filters.ruleId } : {}),
      ...(status && status !== 'ALL' ? { status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      rule: { select: { id: true, name: true, trigger: true } },
      actions: { orderBy: { actionIndex: 'asc' } },
    },
  });
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

type RunAction = { ok: boolean; skipped?: boolean; detail?: unknown };

async function executeAction(
  run: { id: string; ruleId: string; eventKey: string; input: unknown },
  rule: { id: string; name: string; trigger: string },
  action: AutomationAction,
  actionIndex: number,
  payload: Record<string, unknown>,
): Promise<unknown> {
  switch (action.type) {
    case 'SEND_ADMIN_NOTIFICATION': {
      const title = (action.title || `أتمتة: ${rule.name}`).slice(0, 120);
      const body = (action.body || `تم تفعيل أتمتة «${rule.name}».`).slice(0, 500);
      await createNotification({
        type: 'AUTOMATION',
        category: 'system',
        title,
        body,
        data: { automationRunId: run.id, ruleId: rule.id, trigger: rule.trigger },
        dedupeKey: `automation:${run.id}:${actionIndex}`,
        push: {
          title,
          body,
          url: '/admin/automations',
          data: { automationRunId: run.id, screen: 'automations' },
        },
      });
      return { notified: true };
    }
    case 'SEND_CUSTOMER_NOTIFICATION': {
      const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
      if (!orderId) throw new Error('لا يوجد طلب مرتبط لإرسال إشعار للعميل');
      const order = await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
      if (!order) throw new Error('الطلب المرتبط غير موجود');
      const message = (action.message || `تحديث بخصوص طلبك.`).slice(0, 500);
      const exists = await prisma.orderEvent.findFirst({
        where: { orderId, type: 'AUTOMATION_NOTIFICATION', note: message },
        select: { id: true },
      });
      if (!exists) {
        await prisma.orderEvent.create({
          data: {
            orderId,
            type: 'AUTOMATION_NOTIFICATION',
            visibility: 'CUSTOMER',
            actorType: 'SYSTEM',
            note: message,
          },
        });
      }
      return { orderId, message };
    }
    case 'UPDATE_STOREFRONT_CONTENT': {
      const sectionKey = (action.sectionKey || '').trim();
      if (!sectionKey) throw new Error('sectionKey مطلوب');
      let section = await prisma.homepageSection.findUnique({ where: { key: sectionKey } });
      if (!section) section = await prisma.homepageSection.findUnique({ where: { id: sectionKey } });
      if (!section) throw new Error('قسم المتجر غير موجود');
      const draft = isPlainObject(section.draftContent) ? { ...(section.draftContent as Record<string, unknown>) } : {};
      if (typeof action.title === 'string' && action.title.trim()) draft.title = action.title.trim().slice(0, 120);
      if (typeof action.subtitle === 'string' && action.subtitle.trim()) draft.subtitle = action.subtitle.trim().slice(0, 300);
      const nextVisible = typeof action.visible === 'boolean' ? action.visible : section.visible;
      await prisma.homepageSection.update({
        where: { id: section.id },
        data: {
          draftContent: draft as never,
          publishedContent: draft as never,
          publishedAt: new Date(),
          visible: nextVisible,
        },
      });
      await prisma.contentRevision.create({
        data: {
          entityType: 'HomepageSection',
          entityId: section.id,
          snapshot: { key: section.key, visible: nextVisible, content: draft } as never,
          createdBy: null,
        },
      });
      await logActivity({
        adminId: null,
        action: 'AUTOMATION_CONTENT_UPDATED',
        resourceType: 'HomepageSection',
        resourceId: section.id,
        summary: `تحديث محتوى «${section.name}» عبر أتمتة`,
        metadata: { automationRunId: run.id, ruleId: rule.id, visible: nextVisible },
      });
      return { sectionId: section.id, visible: nextVisible };
    }
    case 'ACTIVATE_DROP': {
      const dropId = action.dropId || (typeof payload.dropId === 'string' ? payload.dropId : '');
      if (!dropId) throw new Error('dropId مطلوب لتفعيل الدروب');
      const drop = await prisma.drop.findUnique({ where: { id: dropId }, select: { id: true, status: true } });
      if (!drop) throw new Error('الدروب غير موجود');
      if (drop.status === 'LIVE') return { dropId, alreadyLive: true };
      const { launchDropNow } = await import('./drops');
      await launchDropNow(dropId, null);
      return { dropId, launched: true };
    }
    case 'CLOSE_DROP': {
      const dropId = action.dropId || (typeof payload.dropId === 'string' ? payload.dropId : '');
      if (!dropId) throw new Error('dropId مطلوب لإغلاق الدروب');
      const drop = await prisma.drop.findUnique({ where: { id: dropId }, select: { id: true, status: true } });
      if (!drop) throw new Error('الدروب غير موجود');
      if (['CLOSED', 'ARCHIVED', 'SOLD_OUT'].includes(drop.status)) return { dropId, alreadyClosed: true };
      const { closeDropNow } = await import('./drops');
      await closeDropNow(dropId, null);
      return { dropId, closed: true };
    }
    case 'SEND_LOW_STOCK_ALERT': {
      const productId = typeof payload.productId === 'string' ? payload.productId : '';
      if (!productId) throw new Error('لا يوجد منتج مرتبط لتنبيه المخزون');
      const product = await prisma.product.findUnique({
        where: { id: productId },
        select: { id: true, name: true, lowStockLimit: true, sizes: { where: { active: true }, select: { size: true, stock: true } } },
      });
      if (!product) throw new Error('المنتج غير موجود');
      const threshold = typeof action.threshold === 'number' ? action.threshold : Number(product.lowStockLimit ?? 3);
      const sizes = product.sizes.filter((s) => s.stock <= threshold);
      if (!sizes.length) return { notified: 0 };
      const { notifyLowStock } = await import('@/server/notifications');
      for (const s of sizes) {
        await notifyLowStock(product.id, product.name, s.size, s.stock);
      }
      return { notified: sizes.length, threshold };
    }
    case 'CREATE_INTERNAL_TASK': {
      const title = (action.title || `مهمة من أتمتة ${rule.name}`).slice(0, 160);
      const existing = await prisma.internalTask.findFirst({
        where: { automationRunId: run.id, title },
        select: { id: true },
      });
      if (existing) return { taskId: existing.id, alreadyExists: true };
      const dueAt =
        typeof action.dueInHours === 'number' && action.dueInHours > 0
          ? new Date(Date.now() + action.dueInHours * 60 * 60 * 1000)
          : null;
      const task = await prisma.internalTask.create({
        data: {
          title,
          notes: action.notes ? action.notes.slice(0, 2000) : null,
          dueAt,
          automationRunId: run.id,
          orderId: typeof payload.orderId === 'string' ? payload.orderId : null,
          customerId: typeof payload.customerId === 'string' ? payload.customerId : null,
        },
      });
      await logActivity({
        adminId: null,
        action: 'AUTOMATION_TASK_CREATED',
        resourceType: 'InternalTask',
        resourceId: task.id,
        summary: `إنشاء مهمة «${task.title}» عبر أتمتة`,
        metadata: { automationRunId: run.id, ruleId: rule.id },
      });
      return { taskId: task.id };
    }
    default:
      throw new Error('نوع إجراء غير مدعوم');
  }
}

/** Executes a run. Safe to call repeatedly: claims transitions and skips already-successful actions. */
export async function executeAutomationRun(runId: string): Promise<{ status: string }> {
  const claim = await prisma.automationRun.updateMany({
    where: { id: runId, status: { in: ['PENDING', 'RETRYING'] } },
    data: { status: 'RUNNING', startedAt: new Date(), attempts: { increment: 1 } },
  });
  if (claim.count !== 1) {
    const current = await prisma.automationRun.findUnique({ where: { id: runId }, select: { status: true } });
    return { status: current?.status || 'UNKNOWN' };
  }

  const run = await prisma.automationRun.findUnique({ where: { id: runId }, include: { rule: true } });
  if (!run) return { status: 'MISSING' };

  const payload = isPlainObject(run.input) ? (run.input as Record<string, unknown>) : {};
  const actions = cleanActions(run.rule.actions);

  if (!matchesAutomationConditions(run.rule.conditions, payload)) {
    await prisma.automationRun.updateMany({
      where: { id: run.id, status: 'RUNNING' },
      data: { status: 'SUCCESS', finishedAt: new Date(), result: { skipped: true, reason: 'conditions' } as never, error: null },
    });
    return { status: 'SUCCESS' };
  }

  let allOk = true;
  let lastError: string | null = null;

  for (let index = 0; index < actions.length; index += 1) {
    const action = actions[index];
    let log = await prisma.automationActionLog.findUnique({
      where: { runId_actionIndex: { runId: run.id, actionIndex: index } },
    });
    if (!log) {
      try {
        log = await prisma.automationActionLog.create({
          data: { runId: run.id, actionIndex: index, actionType: action.type, status: 'PENDING' },
        });
      } catch (error) {
        if (!isUniqueError(error)) throw error;
        log = await prisma.automationActionLog.findUnique({
          where: { runId_actionIndex: { runId: run.id, actionIndex: index } },
        });
      }
    }
    if (log?.status === 'SUCCESS') continue;

    await prisma.automationActionLog.update({
      where: { id: log!.id },
      data: { status: 'RUNNING', attempts: { increment: 1 }, startedAt: new Date() },
    });

    try {
      const detail = await executeAction(run, run.rule, action, index, payload);
      await prisma.automationActionLog.update({
        where: { id: log!.id },
        data: { status: 'SUCCESS', finishedAt: new Date(), error: null, result: (detail ?? undefined) as never },
      });
    } catch (error) {
      allOk = false;
      lastError = error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500);
      await prisma.automationActionLog.update({
        where: { id: log!.id },
        data: { status: 'FAILED', finishedAt: new Date(), error: lastError },
      });
    }
  }

  if (allOk) {
    await prisma.automationRun.updateMany({
      where: { id: run.id, status: 'RUNNING' },
      data: { status: 'SUCCESS', finishedAt: new Date(), error: null, result: { actions: actions.length } as never },
    });
    await prisma.automationRule.update({ where: { id: run.ruleId }, data: { lastRunAt: new Date() } });
    return { status: 'SUCCESS' };
  }

  const canRetry = run.attempts < Math.max(1, run.maxAttempts);
  const nextStatus = canRetry ? 'RETRYING' : 'FAILED';
  await prisma.automationRun.updateMany({
    where: { id: run.id, status: 'RUNNING' },
    data: { status: nextStatus, error: lastError, ...(canRetry ? {} : { finishedAt: new Date() }) },
  });
  await prisma.automationRule.update({
    where: { id: run.ruleId },
    data: { failureCount: { increment: 1 }, lastRunAt: new Date() },
  });
  return { status: nextStatus };
}

/**
 * Dispatches an event to all enabled rules for the trigger.
 * Flexible call styles:
 *   dispatchAutomationTrigger(trigger, eventKey, payload)
 *   dispatchAutomationTrigger(trigger, payload)   // event key derived from payload
 * Never throws to callers.
 */
export async function dispatchAutomationTrigger(
  trigger: string,
  eventKeyOrPayload?: string | Record<string, unknown>,
  maybePayload?: Record<string, unknown>,
): Promise<{ runs: number }> {
  try {
    if (!(AUTOMATION_TRIGGERS as readonly string[]).includes(trigger)) return { runs: 0 };
    const eventKey =
      typeof eventKeyOrPayload === 'string' && eventKeyOrPayload.trim()
        ? eventKeyOrPayload.trim()
        : deriveEventKey(trigger, eventKeyOrPayload);
    const payload =
      typeof eventKeyOrPayload === 'string'
        ? maybePayload && isPlainObject(maybePayload)
          ? maybePayload
          : {}
        : isPlainObject(eventKeyOrPayload)
          ? eventKeyOrPayload
          : {};

    const rules = await prisma.automationRule.findMany({ where: { trigger, enabled: true } });
    let dispatched = 0;
    for (const rule of rules) {
      let runId: string | null = null;
      try {
        const run = await prisma.automationRun.create({
          data: {
            ruleId: rule.id,
            eventKey,
            status: 'PENDING',
            input: payload as never,
            maxAttempts: 3,
          },
          select: { id: true },
        });
        runId = run.id;
      } catch (error) {
        if (isUniqueError(error)) continue; // duplicate event for this rule — skip
        console.error('automation run create failed', error);
        continue;
      }
      dispatched += 1;
      try {
        await executeAutomationRun(runId);
      } catch (error) {
        console.error('automation run execution failed', error);
      }
    }
    return { runs: dispatched };
  } catch (error) {
    console.error('automation dispatch failed', error);
    return { runs: 0 };
  }
}

export async function retryAutomationRun(runId: string): Promise<{ ok: boolean; error?: string; status?: string }> {
  const run = await prisma.automationRun.findUnique({ where: { id: runId }, select: { id: true, status: true } });
  if (!run) return { ok: false, error: 'سجل التنفيذ غير موجود' };
  if (!['RETRYING', 'FAILED'].includes(run.status)) {
    return { ok: false, error: 'لا يمكن إعادة المحاولة إلا لتنفيذ فاشل أو قيد الإعادة' };
  }
  const reset = await prisma.automationRun.updateMany({
    where: { id: runId, status: run.status },
    data: { status: 'RETRYING', error: null },
  });
  if (reset.count !== 1) return { ok: false, error: 'تم تحديث السجل بالفعل' };
  const result = await executeAutomationRun(runId);
  return { ok: true, status: result.status };
}

/** Retries RETRYING runs whose backoff has elapsed. Called from cron. */
export async function retryDueAutomationRuns(limit = 20): Promise<{ processed: number }> {
  const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 20)));
  const cutoff = new Date(Date.now() - 2 * 60 * 1000);
  try {
    const due = await prisma.automationRun.findMany({
      where: { status: 'RETRYING', updatedAt: { lte: cutoff } },
      orderBy: { updatedAt: 'asc' },
      take: safeLimit,
      select: { id: true },
    });
    let processed = 0;
    for (const run of due) {
      try {
        await executeAutomationRun(run.id);
        processed += 1;
      } catch (error) {
        console.error('automation retry failed', error);
      }
    }
    return { processed };
  } catch (error) {
    console.error('automation retry sweep failed', error);
    return { processed: 0 };
  }
}

// ---------------------------------------------------------------------------
// Internal tasks
// ---------------------------------------------------------------------------

export async function listInternalTasks(filters?: { status?: string; limit?: number }) {
  const limit = Math.min(200, Math.max(1, Math.floor(Number(filters?.limit || 100)) || 100));
  const status = filters?.status ? String(filters.status).trim().toUpperCase() : '';
  return prisma.internalTask.findMany({
    where: status && status !== 'ALL' ? { status } : undefined,
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: limit,
    include: { automationRun: { select: { id: true, rule: { select: { name: true } } } } },
  });
}

export async function createInternalTask(
  adminId: string | null,
  input: { title: string; notes?: string | null; dueAt?: string | Date | null; priority?: string; orderId?: string | null },
) {
  const title = String(input.title || '').trim();
  if (!title || title.length > 160) throw new AutomationError('عنوان المهمة مطلوب (حتى 160 حرف)');
  const priority = ['LOW', 'NORMAL', 'HIGH'].includes(String(input.priority || '').toUpperCase())
    ? String(input.priority).toUpperCase()
    : 'NORMAL';
  let dueAt: Date | null = null;
  if (input.dueAt) {
    const d = input.dueAt instanceof Date ? input.dueAt : new Date(input.dueAt);
    if (!Number.isNaN(d.getTime())) dueAt = d;
  }
  const task = await prisma.internalTask.create({
    data: {
      title,
      notes: input.notes ? String(input.notes).slice(0, 2000) : null,
      dueAt,
      priority,
      orderId: input.orderId || null,
      createdById: adminId,
    },
  });
  await logActivity({
    adminId,
    action: 'INTERNAL_TASK_CREATED',
    resourceType: 'InternalTask',
    resourceId: task.id,
    summary: `إنشاء مهمة داخلية «${task.title}»`,
    metadata: { priority: task.priority },
  });
  return task;
}

export async function updateInternalTask(
  adminId: string | null,
  id: string,
  input: { status?: string; title?: string; notes?: string | null; priority?: string; dueAt?: string | Date | null },
) {
  const existing = await prisma.internalTask.findUnique({ where: { id } });
  if (!existing) throw new AutomationError('المهمة غير موجودة', 404);
  const data: Prisma.InternalTaskUpdateInput = {};
  if (input.title !== undefined) {
    const title = String(input.title).trim();
    if (!title || title.length > 160) throw new AutomationError('عنوان المهمة غير صالح');
    data.title = title;
  }
  if (input.notes !== undefined) data.notes = input.notes ? String(input.notes).slice(0, 2000) : null;
  if (input.priority !== undefined && ['LOW', 'NORMAL', 'HIGH'].includes(String(input.priority).toUpperCase())) {
    data.priority = String(input.priority).toUpperCase();
  }
  if (input.dueAt !== undefined) {
    if (input.dueAt === null) data.dueAt = null;
    else {
      const d = input.dueAt instanceof Date ? input.dueAt : new Date(input.dueAt);
      if (!Number.isNaN(d.getTime())) data.dueAt = d;
    }
  }
  if (input.status !== undefined) {
    const status = String(input.status).toUpperCase();
    if (!['OPEN', 'DONE'].includes(status)) throw new AutomationError('حالة المهمة غير صالحة');
    data.status = status;
    data.completedAt = status === 'DONE' ? new Date() : null;
  }
  const updated = await prisma.internalTask.update({ where: { id }, data });
  await logActivity({
    adminId,
    action: 'INTERNAL_TASK_UPDATED',
    resourceType: 'InternalTask',
    resourceId: id,
    summary: `تحديث مهمة داخلية «${updated.title}»`,
    metadata: { status: updated.status },
  });
  return updated;
}
