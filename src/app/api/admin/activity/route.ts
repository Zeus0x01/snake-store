import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('activity.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(10, parseInt(url.searchParams.get('pageSize') || '50', 10) || 50));
  const resourceType = (url.searchParams.get('resourceType') || '').trim();
  const action = (url.searchParams.get('action') || '').trim();
  const where: Record<string, unknown> = {};
  if (resourceType) where.resourceType = resourceType;
  if (action) where.action = { contains: action, mode: 'insensitive' };
  const [total, logs] = await Promise.all([
    prisma.activityLog.count({ where: where as never }),
    prisma.activityLog.findMany({
      where: where as never,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { admin: { select: { name: true, email: true, role: true } } },
    }),
  ]);
  return NextResponse.json({ ok: true, logs, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('activity.view');
  if (!admin) return response;
  if (admin.role !== 'OWNER') {
    return NextResponse.json({ ok: false, error: 'حذف سجل النشاط متاح للمالك فقط' }, { status: 403 });
  }
  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as { ids?: unknown; all?: unknown };
  let count = 0;
  if (body.all) {
    const result = await prisma.activityLog.deleteMany({});
    count = result.count;
  } else if (Array.isArray(body.ids)) {
    const ids = [...new Set(body.ids.map(String).filter(Boolean))].slice(0, 500);
    if (!ids.length) return NextResponse.json({ ok: false, error: 'معرّفات السجلات مطلوبة' }, { status: 400 });
    const result = await prisma.activityLog.deleteMany({ where: { id: { in: ids } } });
    count = result.count;
  } else {
    return NextResponse.json({ ok: false, error: 'معرّفات السجلات مطلوبة' }, { status: 400 });
  }
  return NextResponse.json({ ok: true, deleted: count });
}
