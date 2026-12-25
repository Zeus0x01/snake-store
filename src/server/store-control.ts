import { cache } from 'react';
import { cookies } from 'next/headers';
import type { Prisma, StoreControl } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import {
  evaluateStoreAccess,
  createAccessCookieValue,
  verifyAccessCookieValue,
  parseAccessCookieVersion,
  hashStorePassword,
  verifyStorePasswordHash,
  getStoreAccessSecret,
  isStoreMode,
  normalizeStoreMode,
  STORE_ACCESS_COOKIE,
  type StoreMode,
  type PublicStoreControl,
  toPublicStoreControlShape,
} from '@/lib/store-control';
import { processScheduledTasksThrottled, scheduleTask } from '@/server/scheduler';

export type { StoreMode, PublicStoreControl };
export { STORE_ACCESS_COOKIE };

export const STORE_CONTROL_TEXT_LIMITS: Record<string, number> = {
  maintenanceTitle: 200,
  maintenanceMessage: 5000,
  comingSoonTitle: 200,
  comingSoonMessage: 5000,
  comingSoonMediaUrl: 500,
  emergencyTitle: 200,
  emergencyMessage: 5000,
};

export class StoreUnavailableError extends Error {
  code: 'CHECKOUT_DISABLED' | 'STORE_UNAVAILABLE';
  constructor(message: string, code: 'CHECKOUT_DISABLED' | 'STORE_UNAVAILABLE') {
    super(message);
    this.name = 'StoreUnavailableError';
    this.code = code;
  }
}

const TEXT_FIELDS = Object.keys(STORE_CONTROL_TEXT_LIMITS) as (keyof typeof STORE_CONTROL_TEXT_LIMITS)[];

function validateTextLengths(patch: Record<string, unknown>): void {
  for (const field of TEXT_FIELDS) {
    const value = patch[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') throw new Error(`${field} must be a string`);
    if (value.trim().length > STORE_CONTROL_TEXT_LIMITS[field]) {
      throw new Error(`${field} exceeds ${STORE_CONTROL_TEXT_LIMITS[field]} characters`);
    }
  }
}

export function validateComingSoonMediaUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'http:' || url.protocol === 'https:') return trimmed;
  } catch {
    // fall through to error
  }
  throw new Error('comingSoonMediaUrl must be a safe http(s) URL or site-relative path');
}

async function legacyMaintenanceMode(): Promise<boolean> {
  try {
    const row = await prisma.storeSetting.findUnique({ where: { key: 'group:website' } });
    if (row && row.value && typeof row.value === 'object' && !Array.isArray(row.value)) {
      return Boolean((row.value as Record<string, unknown>).maintenanceMode);
    }
  } catch {
    // DB unavailable / setting missing -> not in legacy maintenance.
  }
  return false;
}

async function loadStoreControl(): Promise<StoreControl> {
  const existing = await prisma.storeControl.findUnique({ where: { id: 'primary' } });
  if (existing) return existing;
  // First creation only: migrate legacy website.maintenanceMode once.
  const mode: StoreMode = (await legacyMaintenanceMode()) ? 'MAINTENANCE' : 'ONLINE';
  try {
    return await prisma.storeControl.create({
      data: { id: 'primary', mode, checkoutEnabled: true, accessVersion: 1 },
    });
  } catch (error) {
    // Lost a create race: return the row the winner created.
    const refetched = await prisma.storeControl.findUnique({ where: { id: 'primary' } });
    if (refetched) return refetched;
    throw error;
  }
}

/** One store-control read per request, shared by the page gate and settings. */
export const getStoreControl = cache(loadStoreControl);

export async function getPublicStoreControl(): Promise<PublicStoreControl> {
  return toPublicStoreControlShape(await getStoreControl());
}

function auditSnapshot(control: StoreControl) {
  return {
    mode: control.mode,
    checkoutEnabled: control.checkoutEnabled,
    hasPassword: Boolean(control.passwordHash),
    accessVersion: control.accessVersion,
  };
}

export type UpdateStoreControlPatch = {
  mode?: StoreMode;
  checkoutEnabled?: boolean;
  password?: string;
  clearPassword?: boolean;
  maintenanceTitle?: string;
  maintenanceMessage?: string;
  comingSoonTitle?: string;
  comingSoonMessage?: string;
  comingSoonMediaUrl?: string;
  comingSoonDropAt?: string | null;
  emergencyTitle?: string;
  emergencyMessage?: string;
};

export async function updateStoreControl(adminId: string, patch: UpdateStoreControlPatch): Promise<StoreControl> {
  const before = await getStoreControl();

  validateTextLengths(patch as Record<string, unknown>);

  let nextMode: StoreMode | undefined;
  if (patch.mode !== undefined) {
    if (!isStoreMode(patch.mode)) throw new Error(`Invalid store mode: ${String(patch.mode)}`);
    nextMode = normalizeStoreMode(patch.mode);
  }
  if (patch.checkoutEnabled !== undefined && typeof patch.checkoutEnabled !== 'boolean') {
    throw new Error('checkoutEnabled must be a boolean');
  }
  if (patch.comingSoonDropAt !== undefined && patch.comingSoonDropAt !== null && patch.comingSoonDropAt !== '') {
    if (typeof patch.comingSoonDropAt !== 'string') throw new Error('comingSoonDropAt must be a string');
    const parsed = new Date(patch.comingSoonDropAt);
    if (Number.isNaN(parsed.getTime())) throw new Error('comingSoonDropAt is invalid');
  }
  if (patch.password !== undefined && patch.password !== null && patch.password !== '') {
    if (typeof patch.password !== 'string' || patch.password.length < 6) {
      throw new Error('Store password must be at least 6 characters');
    }
    if (patch.password.length > 200) throw new Error('Store password is too long');
  }
  if (patch.clearPassword && patch.password) {
    throw new Error('Cannot set and clear the store password in the same update');
  }

  const data: Prisma.StoreControlUpdateInput = { updatedById: adminId || null };
  if (patch.comingSoonDropAt !== undefined) {
    if (patch.comingSoonDropAt === null || patch.comingSoonDropAt === '') {
      data.comingSoonDropAt = null;
    } else {
      data.comingSoonDropAt = new Date(patch.comingSoonDropAt);
    }
  }
  if (nextMode) data.mode = nextMode;
  if (typeof patch.checkoutEnabled === 'boolean') data.checkoutEnabled = patch.checkoutEnabled;
  for (const field of TEXT_FIELDS) {
    const value = (patch as Record<string, unknown>)[field];
    if (value === undefined) continue;
    if (value === null) {
      data[field as 'maintenanceTitle'] = null;
    } else if (field === 'comingSoonMediaUrl') {
      data.comingSoonMediaUrl = validateComingSoonMediaUrl(String(value));
    } else {
      const trimmed = String(value).trim();
      data[field as 'maintenanceTitle'] = trimmed ? trimmed : null;
    }
  }

  let bumpAccessVersion = false;
  if (patch.password) {
    data.passwordHash = hashStorePassword(patch.password);
    bumpAccessVersion = true;
  } else if (patch.clearPassword) {
    data.passwordHash = null;
    bumpAccessVersion = true;
  }
  if (nextMode && nextMode !== before.mode) bumpAccessVersion = true;

  const resultingMode = nextMode ?? normalizeStoreMode(before.mode);
  const resultingHash =
    patch.password ? 'set' : patch.clearPassword ? null : before.passwordHash;
  if (resultingMode === 'PASSWORD_PROTECTED' && !resultingHash) {
    throw new Error('A store password is required before switching to PASSWORD_PROTECTED mode');
  }

  if (bumpAccessVersion) data.accessVersion = { increment: 1 };

  const updated = await prisma.storeControl.update({ where: { id: 'primary' }, data });

  await logActivity({
    adminId: adminId || null,
    action: 'STORE_CONTROL_UPDATED',
    resourceType: 'StoreControl',
    resourceId: 'primary',
    summary: 'تحديث حالة المتجر والتحكم بها',
    metadata: {
      before: auditSnapshot(before),
      after: auditSnapshot(updated),
      changedKeys: Object.keys(data),
    },
  });

  return updated;
}

export async function verifyStorePassword(password: string): Promise<boolean> {
  if (!password) return false;
  const control = await prisma.storeControl.findUnique({ where: { id: 'primary' } });
  if (!control?.passwordHash) return false;
  return verifyStorePasswordHash(password, control.passwordHash);
}

export async function scheduleStoreStatus(
  adminId: string,
  input: { mode: StoreMode; checkoutEnabled?: boolean; runAt: Date; label?: string },
): Promise<{ id: string }> {
  if (!isStoreMode(input.mode)) throw new Error(`Invalid store mode: ${String(input.mode)}`);
  const mode = normalizeStoreMode(input.mode);
  const runAt = input.runAt instanceof Date ? input.runAt : new Date(input.runAt);
  if (Number.isNaN(runAt.getTime())) throw new Error('Invalid runAt date');
  if (runAt.getTime() <= Date.now()) throw new Error('runAt must be in the future');

  if (mode === 'PASSWORD_PROTECTED') {
    const control = await getStoreControl();
    if (!control.passwordHash) {
      throw new Error('A store password is required before scheduling PASSWORD_PROTECTED mode');
    }
  }

  const payload: Record<string, unknown> = { mode };
  if (typeof input.checkoutEnabled === 'boolean') payload.checkoutEnabled = input.checkoutEnabled;

  const created = await scheduleTask({
    type: 'STORE_STATUS',
    targetType: 'StoreControl',
    targetId: 'primary',
    payload,
    runAt,
    dedupeKey: `store-status:${runAt.toISOString()}:${mode}`,
    createdById: adminId || null,
  });

  await logActivity({
    adminId: adminId || null,
    action: 'STORE_CONTROL_SCHEDULED',
    resourceType: 'StoreControl',
    resourceId: 'primary',
    summary: `جدولة تغيير حالة المتجر إلى ${mode}`,
    metadata: {
      taskId: created.id,
      mode,
      checkoutEnabled: input.checkoutEnabled ?? null,
      runAt: runAt.toISOString(),
      label: input.label ? input.label.slice(0, 200) : null,
    },
  });

  return created;
}

export type ScheduledStoreStatusPayload = {
  mode?: StoreMode | string;
  checkoutEnabled?: boolean;
  maintenanceTitle?: string | null;
  maintenanceMessage?: string | null;
  comingSoonTitle?: string | null;
  comingSoonMessage?: string | null;
  comingSoonMediaUrl?: string | null;
  emergencyTitle?: string | null;
  emergencyMessage?: string | null;
};

export async function applyScheduledStoreStatus(
  payload: ScheduledStoreStatusPayload,
  opts?: { createdById?: string | null; taskId?: string | null },
): Promise<void> {
  const before = await getStoreControl();
  validateTextLengths(payload as Record<string, unknown>);

  const data: Prisma.StoreControlUpdateInput = {};
  let nextMode: StoreMode | undefined;
  if (payload.mode !== undefined && payload.mode !== null && String(payload.mode).trim() !== '') {
    if (!isStoreMode(payload.mode)) throw new Error(`Invalid STORE_STATUS mode: ${String(payload.mode)}`);
    nextMode = normalizeStoreMode(payload.mode);
    data.mode = nextMode;
  }
  if (typeof payload.checkoutEnabled === 'boolean') data.checkoutEnabled = payload.checkoutEnabled;
  for (const field of TEXT_FIELDS) {
    const value = (payload as Record<string, unknown>)[field];
    if (value === undefined) continue;
    if (value === null) {
      data[field as 'maintenanceTitle'] = null;
    } else if (field === 'comingSoonMediaUrl') {
      const trimmed = String(value).trim();
      // Scheduler payloads historically carry absolute http(s) URLs only;
      // validateComingSoonMediaUrl also accepts site-relative paths.
      data.comingSoonMediaUrl = trimmed ? validateComingSoonMediaUrl(trimmed) : null;
    } else {
      const trimmed = String(value).trim();
      data[field as 'maintenanceTitle'] = trimmed ? trimmed : null;
    }
  }

  const resultingMode = nextMode ?? normalizeStoreMode(before.mode);
  if (resultingMode === 'PASSWORD_PROTECTED' && !before.passwordHash) {
    throw new Error('A store password is required before switching to PASSWORD_PROTECTED mode');
  }
  if (nextMode && nextMode !== before.mode) data.accessVersion = { increment: 1 };
  if (opts?.createdById) data.updatedById = opts.createdById;

  const updated = await prisma.storeControl.update({ where: { id: 'primary' }, data });

  await logActivity({
    adminId: opts?.createdById || null,
    action: 'STORE_STATUS_SCHEDULED_APPLIED',
    resourceType: 'StoreControl',
    resourceId: 'primary',
    summary: `تطبيق حالة المتجر المجدولة (${updated.mode})`,
    metadata: {
      actor: 'SYSTEM',
      scheduled: true,
      taskId: opts?.taskId || null,
      createdById: opts?.createdById || null,
      before: auditSnapshot(before),
      after: auditSnapshot(updated),
    },
  });
}

export async function getStorefrontGate(opts?: { isAdmin?: boolean }): Promise<{
  allowed: boolean;
  checkoutAllowed: boolean;
  mode: StoreMode;
  control: StoreControl;
  reason: string | null;
}> {
  await processScheduledTasksThrottled().catch(() => undefined);
  const control = await getStoreControl();

  let cookieValue: string | undefined;
  try {
    const jar = await cookies();
    cookieValue = jar.get(STORE_ACCESS_COOKIE)?.value;
  } catch {
    // Outside a request scope (tests, cron) there is no cookie jar.
    cookieValue = undefined;
  }

  const secret = getStoreAccessSecret();
  const hasAccessCookie = verifyAccessCookieValue(cookieValue, control.accessVersion, secret);
  const cookieVersion = parseAccessCookieVersion(cookieValue) ?? (hasAccessCookie ? control.accessVersion : null);

  const evaluation = evaluateStoreAccess({
    mode: control.mode,
    checkoutEnabled: control.checkoutEnabled,
    hasAccessCookie,
    accessVersion: control.accessVersion,
    cookieVersion,
    isAdmin: opts?.isAdmin === true,
  });

  return {
    allowed: evaluation.allowed,
    checkoutAllowed: evaluation.checkoutAllowed,
    mode: evaluation.mode,
    control,
    reason: evaluation.reason,
  };
}

export async function assertCheckoutAvailable(opts?: { isAdmin?: boolean }): Promise<void> {
  const gate = await getStorefrontGate(opts);
  if (gate.checkoutAllowed) return;
  if (gate.reason === 'CHECKOUT_DISABLED') {
    throw new StoreUnavailableError('الطلبات متوقفة حاليًا — لا يمكن إتمام الطلب الآن.', 'CHECKOUT_DISABLED');
  }
  throw new StoreUnavailableError('المتجر غير متاح حاليًا.', 'STORE_UNAVAILABLE');
}

export function mintAccessCookieValue(accessVersion: number): string {
  return createAccessCookieValue(accessVersion, getStoreAccessSecret());
}
