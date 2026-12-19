import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
  const [notifications, unread] = await Promise.all([
    prisma.notification.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { reads: { where: { adminId: admin.id } } },
    }),
    prisma.notification.count({ where: { reads: { none: { adminId: admin.id } } } }),
  ]);
  return NextResponse.json({
    ok: true,
    unread,
    notifications: notifications.map((n) => ({
      id: n.id,
      type: n.type,
      category: n.category,
      title: n.title,
      body: n.body,
      data: n.data,
      relatedOrderId: n.relatedOrderId,
      relatedProductId: n.relatedProductId,
      createdAt: n.createdAt,
      read: n.reads.length > 0,
    })),
  });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('notifications.view');
  if (!admin) return response;
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as { ids?: unknown; all?: unknown; read?: unknown };
  const read = body.read !== false;

  if (body.all) {
    const rows = await prisma.notification.findMany({ select: { id: true } });
    if (read && rows.length) {
      await prisma.notificationRead.createMany({
        data: rows.map((n) => ({ notificationId: n.id, adminId: admin.id })),
        skipDuplicates: true,
      });
    }
  } else if (Array.isArray(body.ids)) {
    const ids = body.ids.map(String).slice(0, 200);
    if (read && ids.length) {
      await prisma.notificationRead.createMany({
        data: ids.map((id) => ({ notificationId: id, adminId: admin.id })),
        skipDuplicates: true,
      });
    }
  } else {
    return NextResponse.json({ ok: false, error: 'معرّفات الإشعارات مطلوبة' }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
