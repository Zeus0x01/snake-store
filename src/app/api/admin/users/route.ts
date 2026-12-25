import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { isRole, ROLES, roleLabel } from '@/lib/permissions';
import { hashPassword } from '@/lib/auth';
import { logActivity } from '@/lib/audit';
import { revokePushSubscriptionsForAdmin } from '@/server/notifications';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('users.manage');
  if (!admin) return response;
  const users = await prisma.adminUser.findMany({
    orderBy: { createdAt: 'asc' },
    select: { id: true, email: true, name: true, role: true, active: true, lastLoginAt: true, createdAt: true },
  });
  return NextResponse.json({ ok: true, users });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('users.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const email = String(body.email || '').trim().toLowerCase();
  const name = String(body.name || '').trim();
  const password = String(body.password || '');
  const role = String(body.role || 'ORDER_STAFF');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ ok: false, error: 'بريد إلكتروني غير صالح' }, { status: 400 });
  }
  if (name.length < 2) return NextResponse.json({ ok: false, error: 'الاسم قصير جدًا' }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ ok: false, error: 'كلمة السر 8 أحرف على الأقل' }, { status: 400 });
  if (!isRole(role)) return NextResponse.json({ ok: false, error: 'الدور غير صالح' }, { status: 400 });
  try {
    const user = await prisma.adminUser.create({
      data: { email, name, role, passwordHash: hashPassword(password), active: true },
      select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
    });
    await logActivity({
      adminId: admin.id,
      action: 'ADMIN_USER_CREATED',
      resourceType: 'AdminUser',
      resourceId: user.id,
      summary: `إنشاء مستخدم إداري ${user.email} (${roleLabel(user.role)})`,
    });
    return NextResponse.json({ ok: true, user }, { status: 201 });
  } catch {
    return NextResponse.json({ ok: false, error: 'البريد الإلكتروني مستخدم بالفعل' }, { status: 409 });
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('users.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '');
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المستخدم مطلوب' }, { status: 400 });
  const user = await prisma.adminUser.findUnique({ where: { id } });
  if (!user) return NextResponse.json({ ok: false, error: 'المستخدم غير موجود' }, { status: 404 });
  if (user.id === admin.id && (body.active === false || (body.role && body.role !== user.role))) {
    return NextResponse.json({ ok: false, error: 'لا يمكنك تعطيل أو تغيير دور حسابك الحالي' }, { status: 400 });
  }
  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const nextName = String(body.name).trim();
    if (nextName.length < 2) return NextResponse.json({ ok: false, error: 'الاسم قصير جدًا' }, { status: 400 });
    data.name = nextName;
  }
  if (body.role !== undefined) {
    const role = String(body.role);
    if (!isRole(role)) return NextResponse.json({ ok: false, error: 'الدور غير صالح' }, { status: 400 });
    data.role = role;
  }
  if (body.active !== undefined) data.active = Boolean(body.active);
  if (body.password) {
    const pw = String(body.password);
    if (pw.length < 8) return NextResponse.json({ ok: false, error: 'كلمة السر 8 أحرف على الأقل' }, { status: 400 });
    data.passwordHash = hashPassword(pw);
  }
  const removingOwner =
    user.role === 'OWNER' &&
    user.active &&
    (data.active === false || (typeof data.role === 'string' && data.role !== 'OWNER'));
  if (removingOwner) {
    const activeOwners = await prisma.adminUser.count({ where: { role: 'OWNER', active: true } });
    if (activeOwners <= 1) {
      return NextResponse.json({ ok: false, error: 'لا يمكن تعطيل أو تغيير دور آخر مالك نشط' }, { status: 400 });
    }
  }
  const updated = await prisma.adminUser.update({
    where: { id },
    data: data as never,
    select: { id: true, email: true, name: true, role: true, active: true, lastLoginAt: true, createdAt: true },
  });
  const roleChanged = typeof data.role === 'string' && data.role !== user.role;
  if (data.active === false || data.passwordHash || roleChanged) {
    await prisma.adminSession.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await revokePushSubscriptionsForAdmin(id);
    try {
      const mod = (await import('@/server/mobile-auth')) as {
        revokeMobileSessionsForAdmin?: (adminId: string) => Promise<void>;
      };
      await mod.revokeMobileSessionsForAdmin?.(id);
    } catch (error) {
      console.error('mobile session revoke failed', error);
    }
  }
  await logActivity({
    adminId: admin.id,
    action: 'ADMIN_USER_UPDATED',
    resourceType: 'AdminUser',
    resourceId: id,
    summary: `تعديل المستخدم الإداري ${user.email}`,
    metadata: { changed: Object.keys(data) },
  });
  return NextResponse.json({ ok: true, user: updated });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('users.manage');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = String(body.id || '').trim();
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المستخدم مطلوب' }, { status: 400 });
  if (id === admin.id) {
    return NextResponse.json({ ok: false, error: 'لا يمكنك حذف حسابك الحالي' }, { status: 400 });
  }
  const user = await prisma.adminUser.findUnique({ where: { id }, select: { id: true, email: true, name: true, role: true, active: true } });
  if (!user) return NextResponse.json({ ok: false, error: 'المستخدم غير موجود' }, { status: 404 });
  if (user.role === 'OWNER' && user.active) {
    const activeOwners = await prisma.adminUser.count({ where: { role: 'OWNER', active: true } });
    if (activeOwners <= 1) {
      return NextResponse.json({ ok: false, error: 'لا يمكن حذف آخر مالك نشط' }, { status: 400 });
    }
  }
  await prisma.adminUser.delete({ where: { id } });
  await logActivity({
    adminId: admin.id,
    action: 'ADMIN_USER_DELETED',
    resourceType: 'AdminUser',
    resourceId: id,
    summary: `حذف المستخدم الإداري ${user.email} نهائيًا`,
    metadata: { email: user.email, name: user.name, role: user.role },
  });
  return NextResponse.json({ ok: true, deleted: true });
}
