import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { getAllSettingsForAdmin, setSetting, type SettingGroup } from '@/server/settings';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const GROUPS: SettingGroup[] = ['general', 'checkout', 'orders', 'website', 'notifications'];

export async function GET() {
  const { admin, response } = await requireAdminApi('settings.manage');
  if (!admin) return response;
  const settings = await getAllSettingsForAdmin();
  return NextResponse.json({ ok: true, settings });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('settings.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as { group?: unknown; patch?: unknown };
  const group = String(body.group || '') as SettingGroup;
  if (!GROUPS.includes(group)) return NextResponse.json({ ok: false, error: 'مجموعة إعدادات غير صالحة' }, { status: 400 });
  if (!body.patch || typeof body.patch !== 'object' || Array.isArray(body.patch)) {
    return NextResponse.json({ ok: false, error: 'قيم الإعدادات مطلوبة' }, { status: 400 });
  }
  const patch = body.patch as Record<string, unknown>;
  // Never accept secrets through settings API
  delete patch.privateKey;
  delete patch.telegramBotToken;
  delete patch.whatsappToken;
  delete patch.vapidPrivateKey;
  const next = await setSetting(group, patch, admin.id);
  await logActivity({
    adminId: admin.id,
    action: 'SETTINGS_UPDATED',
    resourceType: 'StoreSetting',
    resourceId: `group:${group}`,
    summary: `تحديث إعدادات ${group}`,
    metadata: { changedKeys: Object.keys(patch) },
  });
  return NextResponse.json({ ok: true, settings: next });
}
