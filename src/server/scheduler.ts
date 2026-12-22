import { Prisma, type ScheduledTask } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { sanitizeAnnouncementText } from '@/lib/content-validation';
import { getAnnouncementAdminState, publishAnnouncement } from '@/server/settings';

export type ScheduledTaskType =
  | 'PRODUCT_PUBLISH'
  | 'DROP_LAUNCH'
  | 'DROP_CLOSE'
  | 'DROP_ARCHIVE'
  | 'SECTION_PUBLISH'
  | 'PAGE_PUBLISH'
  | 'ANNOUNCEMENT_PUBLISH'
  | 'DISCOUNT_START'
  | 'DISCOUNT_END'
  | 'STORE_STATUS';

export const SCHEDULED_TASK_TYPES: ScheduledTaskType[] = [
  'PRODUCT_PUBLISH',
  'DROP_LAUNCH',
  'DROP_CLOSE',
  'DROP_ARCHIVE',
  'SECTION_PUBLISH',
  'PAGE_PUBLISH',
  'ANNOUNCEMENT_PUBLISH',
  'DISCOUNT_START',
  'DISCOUNT_END',
  'STORE_STATUS',
];

export const SCHEDULED_TASK_STATUSES = ['SCHEDULED', 'RUNNING', 'PUBLISHED', 'FAILED', 'CANCELLED'] as const;
export type ScheduledTaskStatus = (typeof SCHEDULED_TASK_STATUSES)[number];

export type ScheduledHandler = (task: ScheduledTask) => Promise<void>;

export const STORE_STATUS_MODES = [
  'ONLINE',
  'OFFLINE',
  'MAINTENANCE',
  'COMING_SOON',
  'PASSWORD_PROTECTED',
  'EMERGENCY',
] as const;
export type StoreStatusMode = (typeof STORE_STATUS_MODES)[number];

const STORE_STATUS_TEXT_LIMITS: Record<string, number> = {
  maintenanceTitle: 200,
  maintenanceMessage: 5000,
  comingSoonTitle: 200,
  comingSoonMessage: 5000,
  comingSoonMediaUrl: 500,
  emergencyTitle: 200,
  emergencyMessage: 5000,
};

const STORE_STATUS_FIELDS = new Set<string>([
  'mode',
  'checkoutEnabled',
  ...Object.keys(STORE_STATUS_TEXT_LIMITS),
]);

/**
 * Validate a STORE_STATUS task payload. Returns an error message when the
 * payload is invalid (unknown fields, unknown mode, wrong types, oversized
 * text/media fields) or `null` when it is safe to persist.
 */
export function validateStoreStatusPayload(payload: unknown): string | null {
  if (payload === undefined || payload === null) {
    return 'STORE_STATUS payload is required (provide at least mode)';
  }
  if (typeof payload !== 'object' || Array.isArray(payload)) {
    return 'STORE_STATUS payload must be a JSON object';
  }
  const record = payload as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 0) {
    return 'STORE_STATUS payload is required (provide at least mode)';
  }
  const unknown = keys.filter((key) => !STORE_STATUS_FIELDS.has(key));
  if (unknown.length) {
    return `Unknown STORE_STATUS payload field(s): ${unknown.join(', ')}`;
  }
  if (record.mode !== undefined) {
    if (typeof record.mode !== 'string' || !(STORE_STATUS_MODES as readonly string[]).includes(record.mode.trim().toUpperCase())) {
      return `Invalid STORE_STATUS mode: ${String(record.mode)} (allowed: ${STORE_STATUS_MODES.join('|')})`;
    }
  }
  if (record.checkoutEnabled !== undefined && typeof record.checkoutEnabled !== 'boolean') {
    return 'STORE_STATUS checkoutEnabled must be a boolean';
  }
  for (const [field, limit] of Object.entries(STORE_STATUS_TEXT_LIMITS)) {
    const value = record[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') return `STORE_STATUS ${field} must be a string`;
    if (value.trim().length > limit) return `STORE_STATUS ${field} exceeds ${limit} characters`;
    if (field === 'comingSoonMediaUrl' && value.trim()) {
      let url: URL;
      try {
        url = new URL(value.trim());
      } catch {
        return 'STORE_STATUS comingSoonMediaUrl must be a valid http(s) URL';
      }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return 'STORE_STATUS comingSoonMediaUrl must be a valid http(s) URL';
      }
    }
  }
  return null;
}

const handlers = new Map<ScheduledTaskType, ScheduledHandler>();
const RETRY_DELAY_MS = 5 * 60 * 1000;
const OPPORTUNISTIC_KEY = 'scheduler:last-opportunistic';
const OPPORTUNISTIC_THROTTLE_MS = 20_000;

/** Register (or override) the handler for a scheduled task type. */
export function registerScheduledHandler(type: ScheduledTaskType, handler: ScheduledHandler): void {
  handlers.set(type, handler);
}

/**
 * Lazily import `scheduler-overrides` and apply any overrides it registers,
 * so the cron/admin function graphs (which only import this module) honor
 * overrides maintained by Tasks 3/4. Called before dispatch on every run;
 * the dynamic import is cached by the runtime after the first load and
 * applying the override map is idempotent.
 */
async function ensureSchedulerOverridesLoaded(): Promise<void> {
  try {
    const mod = await import('./scheduler-overrides');
    for (const [type, handler] of mod.registerSchedulerOverrides()) {
      handlers.set(type, handler);
    }
  } catch (error) {
    console.error('failed to load scheduler overrides, using default handlers', error);
  }
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function requireTarget(task: ScheduledTask, label: string): string {
  const id = typeof task.targetId === 'string' ? task.targetId.trim() : '';
  if (!id) throw new Error(`${label} target id is required`);
  return id;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message.slice(0, 4000);
  const text = String(error ?? '').trim();
  return (text || 'Scheduled task failed').slice(0, 4000);
}

function parseRunAt(value: Date | string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid runAt date');
  return date;
}

export async function scheduleTask(input: {
  type: ScheduledTaskType;
  targetType: string;
  targetId?: string | null;
  payload?: Record<string, unknown>;
  runAt: Date;
  dedupeKey?: string | null;
  createdById?: string | null;
  maxAttempts?: number;
}): Promise<{ id: string }> {
  const runAt = parseRunAt(input.runAt);
  const targetType = String(input.targetType || '').trim();
  if (!targetType) throw new Error('targetType is required');
  const targetId = input.targetId == null ? null : String(input.targetId).trim() || null;
  const dedupeKey = input.dedupeKey == null ? null : String(input.dedupeKey).trim() || null;
  const maxAttempts = Math.max(1, Math.floor(Number(input.maxAttempts ?? 3)) || 3);

  if (dedupeKey) {
    const existing = await prisma.scheduledTask.findUnique({ where: { dedupeKey } });
    if (existing) return { id: existing.id };
  }

  try {
    const task = await prisma.scheduledTask.create({
      data: {
        type: input.type,
        status: 'SCHEDULED',
        targetType,
        targetId,
        payload: input.payload ? (input.payload as Prisma.InputJsonValue) : undefined,
        runAt,
        dedupeKey,
        createdById: input.createdById || null,
        maxAttempts,
      },
      select: { id: true },
    });
    return { id: task.id };
  } catch (error) {
    if (dedupeKey && error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await prisma.scheduledTask.findUnique({ where: { dedupeKey } });
      if (existing) return { id: existing.id };
    }
    throw error;
  }
}

export async function cancelTask(id: string, _adminId?: string | null): Promise<boolean> {
  const taskId = String(id || '').trim();
  if (!taskId) return false;
  const result = await prisma.scheduledTask.updateMany({
    where: { id: taskId, status: 'SCHEDULED' },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
  return result.count === 1;
}

export async function runDueScheduledTasks(opts?: { limit?: number; now?: Date; ids?: string[] }): Promise<{
  processed: number;
  published: number;
  failed: number;
  skipped: number;
}> {
  const now = opts?.now ? new Date(opts.now) : new Date();
  const rawLimit = Number(opts?.limit ?? 50);
  const limit = Math.min(200, Math.max(1, Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 50));

  await ensureSchedulerOverridesLoaded();

  // Optional id scoping isolates callers (tests) to their own tasks so a
  // logical `now` can never claim unrelated SCHEDULED rows in a shared DB.
  const ids = opts?.ids ? [...new Set(opts.ids.map((id) => String(id).trim()).filter(Boolean))] : undefined;

  const due = await prisma.scheduledTask.findMany({
    where: {
      status: 'SCHEDULED',
      runAt: { lte: now },
      ...(ids ? { id: { in: ids } } : {}),
    },
    orderBy: { runAt: 'asc' },
    take: limit,
  });

  let processed = 0;
  let published = 0;
  let failed = 0;
  let skipped = 0;

  for (const candidate of due) {
    const claim = await prisma.scheduledTask.updateMany({
      where: { id: candidate.id, status: 'SCHEDULED', runAt: { lte: now } },
      data: { status: 'RUNNING', attempts: { increment: 1 }, startedAt: now },
    });
    if (claim.count !== 1) {
      skipped += 1;
      continue;
    }
    processed += 1;

    const task = await prisma.scheduledTask.findUnique({ where: { id: candidate.id } });
    if (!task) {
      skipped += 1;
      processed -= 1;
      continue;
    }

    const handler = handlers.get(task.type as ScheduledTaskType);
    if (!handler) {
      await prisma.scheduledTask.updateMany({
        where: { id: task.id, status: 'RUNNING' },
        data: { status: 'FAILED', lastError: 'No handler registered' },
      });
      failed += 1;
      continue;
    }

    try {
      await handler(task);
      await prisma.scheduledTask.updateMany({
        where: { id: task.id, status: 'RUNNING' },
        data: { status: 'PUBLISHED', completedAt: new Date(), lastError: null },
      });
      published += 1;
    } catch (error) {
      failed += 1;
      const message = errorMessage(error);
      const attempts = task.attempts;
      const maxAttempts = Math.max(1, task.maxAttempts);
      if (attempts >= maxAttempts) {
        await prisma.scheduledTask.updateMany({
          where: { id: task.id, status: 'RUNNING' },
          data: { status: 'FAILED', lastError: message },
        });
      } else {
        await prisma.scheduledTask.updateMany({
          where: { id: task.id, status: 'RUNNING' },
          data: {
            status: 'SCHEDULED',
            lastError: message,
            runAt: new Date(now.getTime() + attempts * RETRY_DELAY_MS),
          },
        });
      }
    }
  }

  return { processed, published, failed, skipped };
}

function lastOpportunisticMs(value: unknown): number {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const raw = (value as Record<string, unknown>).at;
    if (typeof raw === 'string' || typeof raw === 'number') return new Date(raw).getTime();
    return NaN;
  }
  if (typeof value === 'string' || typeof value === 'number') return new Date(value).getTime();
  return NaN;
}

/** Best-effort opportunistic processing used by public storefront requests. */
export async function processScheduledTasksThrottled(now: Date = new Date(), opts?: { ids?: string[] }): Promise<void> {
  try {
    const current = new Date(now);
    const row = await prisma.storeSetting.findUnique({ where: { key: OPPORTUNISTIC_KEY } });
    if (row) {
      const last = lastOpportunisticMs(row.value);
      if (Number.isFinite(last) && current.getTime() - last < OPPORTUNISTIC_THROTTLE_MS) return;
    }
    await prisma.storeSetting.upsert({
      where: { key: OPPORTUNISTIC_KEY },
      create: { key: OPPORTUNISTIC_KEY, group: 'scheduler', value: { at: current.toISOString() } as never },
      update: { value: { at: current.toISOString() } as never },
    });
    await runDueScheduledTasks({ now: current, ids: opts?.ids });
  } catch (error) {
    console.error('scheduled tasks opportunistic run failed', error);
  }
}

// ---------- Default handlers ----------

async function handleProductPublish(task: ScheduledTask) {
  const id = requireTarget(task, 'Product');
  const result = await prisma.product.updateMany({
    where: { id },
    data: { active: true, status: 'ACTIVE', publishedAt: new Date() },
  });
  if (result.count === 0) throw new Error('Product not found');
  await logActivity({
    adminId: task.createdById || null,
    action: 'PRODUCT_PUBLISHED',
    resourceType: 'Product',
    resourceId: id,
    summary: 'نشر منتج عبر جدولة الإطلاق',
    metadata: { taskId: task.id },
  });
}

async function handleSectionPublish(task: ScheduledTask) {
  const target = requireTarget(task, 'HomepageSection');
  let section = await prisma.homepageSection.findUnique({ where: { id: target } });
  if (!section) section = await prisma.homepageSection.findUnique({ where: { key: target } });
  if (!section) throw new Error('Homepage section not found');

  const unchanged =
    section.publishedAt !== null &&
    JSON.stringify(section.publishedContent ?? null) === JSON.stringify(section.draftContent ?? null);
  if (unchanged) return;

  const updated = await prisma.homepageSection.update({
    where: { id: section.id },
    data: {
      publishedContent: section.draftContent as never,
      publishedAt: new Date(),
      updatedBy: task.createdById || null,
    },
  });
  await prisma.contentRevision.create({
    data: {
      entityType: 'HomepageSection',
      entityId: section.id,
      snapshot: section.draftContent as never,
      createdBy: task.createdById || null,
    },
  });
  await logActivity({
    adminId: task.createdById || null,
    action: 'CONTENT_SECTION_PUBLISHED',
    resourceType: 'HomepageSection',
    resourceId: section.id,
    summary: `نشر قسم ${updated.name}`,
    metadata: { taskId: task.id },
  });
}

async function handlePagePublish(task: ScheduledTask) {
  const target = requireTarget(task, 'ContentPage');
  let page = await prisma.contentPage.findUnique({ where: { id: target } });
  if (!page) page = await prisma.contentPage.findUnique({ where: { slug: target } });
  if (!page) throw new Error('Content page not found');
  if (!page.title.trim() || !page.draftBody.trim()) throw new Error('Cannot publish an empty page');
  if (page.status === 'PUBLISHED' && page.publishedBody === page.draftBody) return;

  const updated = await prisma.contentPage.update({
    where: { id: page.id },
    data: {
      publishedBody: page.draftBody,
      status: 'PUBLISHED',
      publishedAt: new Date(),
      updatedBy: task.createdById || null,
    },
  });
  await prisma.contentRevision.create({
    data: {
      entityType: 'ContentPage',
      entityId: page.id,
      snapshot: { title: page.title, body: page.draftBody },
      createdBy: task.createdById || null,
    },
  });
  await logActivity({
    adminId: task.createdById || null,
    action: 'CONTENT_PAGE_PUBLISHED',
    resourceType: 'ContentPage',
    resourceId: page.id,
    summary: `نشر صفحة ${updated.title}`,
    metadata: { taskId: task.id },
  });
}

async function handleAnnouncementPublish(task: ScheduledTask) {
  const payload = asRecord(task.payload);
  const hasProvided = payload.enabled !== undefined || payload.draftEnabled !== undefined || payload.text !== undefined || payload.draftText !== undefined;
  const state = await getAnnouncementAdminState();
  const enabled = hasProvided
    ? payload.enabled !== undefined
      ? Boolean(payload.enabled)
      : payload.draftEnabled !== undefined
        ? Boolean(payload.draftEnabled)
        : state.draftEnabled
    : state.draftEnabled;
  const rawText = hasProvided
    ? payload.text !== undefined
      ? payload.text
      : payload.draftText !== undefined
        ? payload.draftText
        : state.draftText
    : state.draftText;
  const text = sanitizeAnnouncementText(rawText);
  if (enabled && !text) throw new Error('Announcement text is required when enabled');

  await publishAnnouncement({ enabled, text }, task.createdById || undefined);
  await prisma.contentRevision.create({
    data: {
      entityType: 'Announcement',
      entityId: 'website',
      snapshot: { enabled, text },
      createdBy: task.createdById || null,
    },
  });
  await logActivity({
    adminId: task.createdById || null,
    action: 'CONTENT_ANNOUNCEMENT_PUBLISHED',
    resourceType: 'StoreSetting',
    resourceId: 'announcement',
    summary: 'نشر إعلان الصفحة الرئيسية عبر جدولة الإطلاق',
    metadata: { enabled, textLength: text.length, taskId: task.id },
  });
}

async function handleDiscountToggle(task: ScheduledTask, active: boolean) {
  const id = requireTarget(task, 'Discount');
  const result = await prisma.discount.updateMany({ where: { id }, data: { active } });
  if (result.count === 0) throw new Error('Discount not found');
  await logActivity({
    adminId: task.createdById || null,
    action: active ? 'DISCOUNT_SCHEDULED_STARTED' : 'DISCOUNT_SCHEDULED_ENDED',
    resourceType: 'Discount',
    resourceId: id,
    summary: active ? 'تفعيل كوبون عبر جدولة الإطلاق' : 'تعطيل كوبون عبر جدولة الإطلاق',
    metadata: { taskId: task.id },
  });
}

async function handleDropLaunch(task: ScheduledTask) {
  const id = requireTarget(task, 'Drop');
  const existing = await prisma.drop.findUnique({ where: { id } });
  if (!existing) throw new Error('Drop not found');
  if (existing.status === 'LIVE') return;
  if (existing.status === 'PUBLISHED') {
    await prisma.drop.update({
      where: { id },
      data: { status: 'LIVE', publishedAt: existing.publishedAt ?? new Date() },
    });
    await logActivity({
      adminId: task.createdById || null,
      action: 'DROP_LAUNCHED',
      resourceType: 'Drop',
      resourceId: id,
      summary: `إطلاق دروب ${existing.name} عبر جدولة الإطلاق`,
      metadata: { taskId: task.id },
    });
    return;
  }
  if (!['DRAFT', 'SCHEDULED'].includes(existing.status)) {
    throw new Error(`Cannot launch drop from status ${existing.status}`);
  }
  const now = new Date();
  const result = await prisma.drop.updateMany({
    where: { id, status: { in: ['DRAFT', 'SCHEDULED'] } },
    data: { status: 'LIVE', publishedAt: now },
  });
  if (result.count === 0) {
    const current = await prisma.drop.findUnique({ where: { id } });
    if (!current) throw new Error('Drop not found');
    if (current.status === 'LIVE' || current.status === 'PUBLISHED') return;
    throw new Error(`Cannot launch drop from status ${current.status}`);
  }
  await logActivity({
    adminId: task.createdById || null,
    action: 'DROP_LAUNCHED',
    resourceType: 'Drop',
    resourceId: id,
    summary: `إطلاق دروب ${existing.name} عبر جدولة الإطلاق`,
    metadata: { taskId: task.id },
  });
}

async function handleDropClose(task: ScheduledTask) {
  const id = requireTarget(task, 'Drop');
  const result = await prisma.drop.updateMany({
    where: { id, status: { in: ['LIVE', 'PUBLISHED'] } },
    data: { status: 'CLOSED' },
  });
  if (result.count === 0) {
    const current = await prisma.drop.findUnique({ where: { id } });
    if (!current) throw new Error('Drop not found');
    if (current.status === 'CLOSED') return;
    throw new Error(`Cannot close drop from status ${current.status}`);
  }
  const drop = await prisma.drop.findUnique({ where: { id }, select: { name: true } });
  await logActivity({
    adminId: task.createdById || null,
    action: 'DROP_CLOSED',
    resourceType: 'Drop',
    resourceId: id,
    summary: `إغلاق دروب ${drop?.name || id} عبر جدولة الإطلاق`,
    metadata: { taskId: task.id },
  });
}

async function handleDropArchive(task: ScheduledTask) {
  const id = requireTarget(task, 'Drop');
  const now = new Date();
  const result = await prisma.drop.updateMany({
    where: { id, status: { not: 'ARCHIVED' } },
    data: { status: 'ARCHIVED', archivedAt: now },
  });
  if (result.count === 0) {
    const current = await prisma.drop.findUnique({ where: { id } });
    if (!current) throw new Error('Drop not found');
    if (current.status === 'ARCHIVED') return;
    throw new Error(`Cannot archive drop from status ${current.status}`);
  }
  const drop = await prisma.drop.findUnique({ where: { id }, select: { name: true } });
  await logActivity({
    adminId: task.createdById || null,
    action: 'DROP_ARCHIVED',
    resourceType: 'Drop',
    resourceId: id,
    summary: `أرشفة دروب ${drop?.name || id} عبر جدولة الإطلاق`,
    metadata: { taskId: task.id },
  });
}

async function handleStoreStatus(task: ScheduledTask) {
  const invalid = validateStoreStatusPayload(task.payload);
  if (invalid) throw new Error(invalid);
  const payload = asRecord(task.payload);
  const mode =
    typeof payload.mode === 'string' && payload.mode.trim()
      ? (payload.mode.trim().toUpperCase() as StoreStatusMode)
      : undefined;
  const data: Prisma.StoreControlUpdateInput = {};
  if (mode) data.mode = mode;
  if (typeof payload.checkoutEnabled === 'boolean') data.checkoutEnabled = payload.checkoutEnabled;
  for (const field of Object.keys(STORE_STATUS_TEXT_LIMITS) as (keyof typeof STORE_STATUS_TEXT_LIMITS)[]) {
    if (payload[field] !== undefined) {
      const value = payload[field] == null ? null : String(payload[field]).trim();
      data[field as 'maintenanceTitle'] = value === '' && field === 'comingSoonMediaUrl' ? null : value;
    }
  }
  if (task.createdById) data.updatedById = task.createdById;

  const updated = await prisma.storeControl.upsert({
    where: { id: 'primary' },
    create: {
      id: 'primary',
      mode: mode ?? 'ONLINE',
      checkoutEnabled: typeof payload.checkoutEnabled === 'boolean' ? payload.checkoutEnabled : true,
      updatedById: task.createdById || null,
    },
    update: data,
  });
  await logActivity({
    adminId: task.createdById || null,
    action: 'STORE_STATUS_SCHEDULED_APPLIED',
    resourceType: 'StoreControl',
    resourceId: 'primary',
    summary: `تطبيق حالة المتجر المجدولة (${updated.mode})`,
    metadata: { taskId: task.id, mode: updated.mode, checkoutEnabled: updated.checkoutEnabled },
  });
}

registerScheduledHandler('PRODUCT_PUBLISH', handleProductPublish);
registerScheduledHandler('SECTION_PUBLISH', handleSectionPublish);
registerScheduledHandler('PAGE_PUBLISH', handlePagePublish);
registerScheduledHandler('ANNOUNCEMENT_PUBLISH', handleAnnouncementPublish);
registerScheduledHandler('DISCOUNT_START', (task) => handleDiscountToggle(task, true));
registerScheduledHandler('DISCOUNT_END', (task) => handleDiscountToggle(task, false));
registerScheduledHandler('DROP_LAUNCH', handleDropLaunch);
registerScheduledHandler('DROP_CLOSE', handleDropClose);
registerScheduledHandler('DROP_ARCHIVE', handleDropArchive);
registerScheduledHandler('STORE_STATUS', handleStoreStatus);
