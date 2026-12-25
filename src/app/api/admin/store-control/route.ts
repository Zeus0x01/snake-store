import { NextResponse } from 'next/server';
import { getCurrentAdmin, requireAdminApi } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import {
  STORE_CONTROL_TEXT_LIMITS,
  getStoreControl,
  scheduleStoreStatus,
  updateStoreControl,
  validateComingSoonMediaUrl,
  type UpdateStoreControlPatch,
} from '@/server/store-control';
import { isStoreMode, normalizeStoreMode, type StoreMode } from '@/lib/store-control';
import { cancelTask } from '@/server/scheduler';

export const dynamic = 'force-dynamic';

const TEXT_LIMITS: Record<string, number> = STORE_CONTROL_TEXT_LIMITS;

function sanitizeControl(control: Awaited<ReturnType<typeof getStoreControl>>) {
  return {
    id: control.id,
    mode: control.mode,
    checkoutEnabled: control.checkoutEnabled,
    hasPassword: Boolean(control.passwordHash),
    accessVersion: control.accessVersion,
    maintenanceTitle: control.maintenanceTitle,
    maintenanceMessage: control.maintenanceMessage,
    comingSoonTitle: control.comingSoonTitle,
    comingSoonMessage: control.comingSoonMessage,
    comingSoonMediaUrl: control.comingSoonMediaUrl,
    comingSoonDropAt: control.comingSoonDropAt ? control.comingSoonDropAt.toISOString() : null,
    emergencyTitle: control.emergencyTitle,
    emergencyMessage: control.emergencyMessage,
    updatedById: control.updatedById,
    createdAt: control.createdAt,
    updatedAt: control.updatedAt,
  };
}

async function requireStoreControlRead() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return { admin: null, response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }) };
  }
  if (!hasPermission(admin.role, 'store.control') && !hasPermission(admin.role, 'settings.manage')) {
    return { admin: null, response: NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 }) };
  }
  return { admin, response: null };
}

export async function GET() {
  const { admin, response } = await requireStoreControlRead();
  if (!admin) return response;
  const control = await getStoreControl();
  return NextResponse.json({ ok: true, control: sanitizeControl(control) });
}

function badRequest(message: string) {
  return NextResponse.json({ ok: false, error: message }, { status: 400 });
}

function parseUpdatePatch(body: Record<string, unknown>): { patch: UpdateStoreControlPatch } | { error: string } {
  const rawPatch =
    body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch)
      ? (body.patch as Record<string, unknown>)
      : body;

  const patch: UpdateStoreControlPatch = {};

  if (rawPatch.mode !== undefined) {
    if (!isStoreMode(rawPatch.mode)) return { error: 'حالة متجر غير صالحة' };
    patch.mode = normalizeStoreMode(rawPatch.mode) as StoreMode;
  }
  if (rawPatch.checkoutEnabled !== undefined) {
    if (typeof rawPatch.checkoutEnabled !== 'boolean') return { error: 'checkoutEnabled يجب أن يكون صحيحًا أو خطأ' };
    patch.checkoutEnabled = rawPatch.checkoutEnabled;
  }
  for (const field of Object.keys(TEXT_LIMITS)) {
    const value = rawPatch[field];
    if (value === undefined) continue;
    if (value !== null && typeof value !== 'string') return { error: `${field} يجب أن يكون نصًا` };
    if (typeof value === 'string' && value.trim().length > TEXT_LIMITS[field]) {
      return { error: `${field} طويل جدًا (الحد ${TEXT_LIMITS[field]} حرف)` };
    }
    (patch as Record<string, unknown>)[field] = value;
  }
  if (typeof patch.comingSoonMediaUrl === 'string' && patch.comingSoonMediaUrl.trim()) {
    try {
      validateComingSoonMediaUrl(patch.comingSoonMediaUrl);
    } catch {
      return { error: 'رابط صورة "قريبًا" يجب أن يكون http(s) صالحًا أو مسارًا من الموقع' };
    }
  }
  if (rawPatch.comingSoonDropAt !== undefined) {
    if (rawPatch.comingSoonDropAt !== null && typeof rawPatch.comingSoonDropAt !== 'string') {
      return { error: 'comingSoonDropAt يجب أن يكون نصًا' };
    }
    if (typeof rawPatch.comingSoonDropAt === 'string' && rawPatch.comingSoonDropAt.trim()) {
      const parsed = new Date(rawPatch.comingSoonDropAt);
      if (Number.isNaN(parsed.getTime())) return { error: 'تاريخ الدروب غير صالح' };
    }
    patch.comingSoonDropAt = rawPatch.comingSoonDropAt === null ? null : (rawPatch.comingSoonDropAt as string);
  }
  if (rawPatch.password !== undefined && rawPatch.password !== null && rawPatch.password !== '') {
    if (typeof rawPatch.password !== 'string') return { error: 'كلمة المرور يجب أن تكون نصًا' };
    if (rawPatch.password.length < 6) return { error: 'كلمة مرور المتجر يجب أن تكون 6 أحرف على الأقل' };
    if (rawPatch.password.length > 200) return { error: 'كلمة المرور طويلة جدًا' };
    patch.password = rawPatch.password;
  }
  if (rawPatch.clearPassword !== undefined) {
    if (typeof rawPatch.clearPassword !== 'boolean') return { error: 'clearPassword يجب أن يكون صحيحًا أو خطأ' };
    patch.clearPassword = rawPatch.clearPassword;
  }
  if (patch.password && patch.clearPassword) return { error: 'لا يمكن تعيين كلمة المرور ومسحها في نفس الوقت' };

  return { patch };
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('store.control');
  if (!admin) return response;

  const limited = await rateLimit(`store-control:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const action = String(body.action || 'update');

  try {
    if (action === 'update') {
      const parsed = parseUpdatePatch(body);
      if ('error' in parsed) return badRequest(parsed.error);
      const control = await updateStoreControl(admin.id, parsed.patch);
      return NextResponse.json({ ok: true, control: sanitizeControl(control) });
    }

    if (action === 'schedule') {
      if (!isStoreMode(body.mode)) return badRequest('حالة المتجر المجدولة غير صالحة');
      if (body.checkoutEnabled !== undefined && typeof body.checkoutEnabled !== 'boolean') {
        return badRequest('checkoutEnabled يجب أن يكون صحيحًا أو خطأ');
      }
      if (typeof body.runAt !== 'string' || !body.runAt.trim()) return badRequest('تاريخ التنفيذ مطلوب');
      const runAt = new Date(body.runAt);
      if (Number.isNaN(runAt.getTime())) return badRequest('تاريخ التنفيذ غير صالح');
      if (runAt.getTime() <= Date.now()) return badRequest('تاريخ التنفيذ يجب أن يكون في المستقبل');
      const label = typeof body.label === 'string' ? body.label.slice(0, 200) : undefined;
      const created = await scheduleStoreStatus(admin.id, {
        mode: normalizeStoreMode(body.mode),
        checkoutEnabled: typeof body.checkoutEnabled === 'boolean' ? body.checkoutEnabled : undefined,
        runAt,
        label,
      });
      return NextResponse.json({ ok: true, id: created.id, taskId: created.id }, { status: 201 });
    }

    if (action === 'clearSchedule') {
      const id = typeof body.id === 'string' ? body.id.trim() : '';
      if (!id) return badRequest('معرّف المهمة مطلوب');
      const cancelled = await cancelTask(id, admin.id);
      if (!cancelled) {
        return NextResponse.json({ ok: false, error: 'لا يمكن إلغاء المهمة في حالتها الحالية' }, { status: 409 });
      }
      await logActivity({
        adminId: admin.id,
        action: 'STORE_CONTROL_SCHEDULE_CANCELLED',
        resourceType: 'StoreControl',
        resourceId: 'primary',
        summary: 'إلغاء تغيير حالة متجر مجدول',
        metadata: { taskId: id },
      });
      return NextResponse.json({ ok: true, taskId: id });
    }

    return badRequest('إجراء غير معروف');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'تعذّر تنفيذ العملية';
    // Server-side invariants (e.g. password required) are client errors.
    if (/password|mode|runAt|future|characters|boolean|string|URL/i.test(message)) {
      return badRequest(message);
    }
    console.error('store-control API failed', error);
    return NextResponse.json({ ok: false, error: 'تعذّر تنفيذ العملية' }, { status: 500 });
  }
}
