import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('customers.view');
  if (!admin) return response;
  const url = new URL(request.url);
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const format = url.searchParams.get('format');
  const rows = await prisma.newsletter.findMany({ orderBy: { createdAt: 'desc' } });
  const filtered = q ? rows.filter((r) => r.email.toLowerCase().includes(q)) : rows;
  if (format === 'csv') {
    const csv = ['Email,Subscribed At', ...filtered.map((r) => `${r.email},${r.createdAt.toISOString()}`)].join('\r\n');
    return new Response('\uFEFF' + csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="snake-newsletter-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }
  return NextResponse.json({ ok: true, subscribers: filtered, total: filtered.length });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('customers.edit');
  if (!admin) return response;
  const url = new URL(request.url);
  const id = url.searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف المشترك مطلوب' }, { status: 400 });
  const sub = await prisma.newsletter.findUnique({ where: { id } });
  if (!sub) return NextResponse.json({ ok: false, error: 'المشترك غير موجود' }, { status: 404 });
  await prisma.newsletter.delete({ where: { id } });
  await logActivity({ adminId: admin.id, action: 'NEWSLETTER_REMOVED', resourceType: 'Newsletter', resourceId: id, summary: `حذف مشترك النشرة ${sub.email}` });
  return NextResponse.json({ ok: true });
}
