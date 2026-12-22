import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireAdminApi } from '@/lib/auth';
import { rateLimit, requireMutationOrigin, tooManyRequests } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { generateDropAccessCode, hashDropAccessCode } from '@/lib/drop-access';

export const dynamic = 'force-dynamic';

function parseDate(value: unknown): Date | null {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

function sanitizeCode(code: {
  id: string;
  label: string | null;
  maxUses: number | null;
  uses: number;
  expiresAt: Date | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: code.id,
    label: code.label,
    maxUses: code.maxUses,
    uses: code.uses,
    expiresAt: code.expiresAt ? code.expiresAt.toISOString() : null,
    active: code.active,
    createdAt: code.createdAt.toISOString(),
    updatedAt: code.updatedAt.toISOString(),
  };
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;
  const dropId = new URL(request.url).searchParams.get('dropId') || '';
  if (!dropId) return NextResponse.json({ ok: false, error: 'معرّف الدروب مطلوب' }, { status: 400 });

  const codes = await prisma.dropAccessCode.findMany({
    where: { dropId },
    orderBy: { createdAt: 'desc' },
  });
  return NextResponse.json({ ok: true, codes: codes.map(sanitizeCode) });
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;

  const limited = await rateLimit(`admin-drop-codes:${admin.id}`, 60, 10 * 60);
  if (!limited.allowed) return tooManyRequests(limited.resetAt);

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const dropId = typeof body.dropId === 'string' ? body.dropId.trim() : '';
  if (!dropId) return NextResponse.json({ ok: false, error: 'معرّف الدروب مطلوب' }, { status: 400 });

  const drop = await prisma.drop.findUnique({ where: { id: dropId }, select: { id: true, name: true } });
  if (!drop) return NextResponse.json({ ok: false, error: 'الدروب غير موجود' }, { status: 404 });

  const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 120) : null;
  const maxUsesRaw = body.maxUses;
  let maxUses: number | null = null;
  if (maxUsesRaw !== undefined && maxUsesRaw !== null && maxUsesRaw !== '') {
    const n = Math.floor(Number(maxUsesRaw));
    if (!Number.isFinite(n) || n < 1) {
      return NextResponse.json({ ok: false, error: 'عدد الاستخدامات يجب أن يكون 1 أو أكثر' }, { status: 400 });
    }
    maxUses = n;
  }
  const expiresAt = parseDate(body.expiresAt);
  if (body.expiresAt && !expiresAt) {
    return NextResponse.json({ ok: false, error: 'تاريخ الانتهاء غير صالح' }, { status: 400 });
  }
  if (expiresAt && expiresAt.getTime() <= Date.now()) {
    return NextResponse.json({ ok: false, error: 'تاريخ الانتهاء يجب أن يكون في المستقبل' }, { status: 400 });
  }

  let created: Awaited<ReturnType<typeof prisma.dropAccessCode.create>> | null = null;
  let plainCode = '';
  for (let attempt = 0; attempt < 6; attempt += 1) {
    plainCode = generateDropAccessCode();
    const codeHash = hashDropAccessCode(plainCode);
    try {
      created = await prisma.dropAccessCode.create({
        data: { dropId, codeHash, label, maxUses, expiresAt, active: true },
      });
      break;
    } catch (error) {
      if ((error as { code?: string })?.code !== 'P2002') throw error;
    }
  }
  if (!created) {
    return NextResponse.json({ ok: false, error: 'تعذّر توليد كود فريد — حاول مرة أخرى' }, { status: 500 });
  }

  await logActivity({
    adminId: admin.id,
    action: 'DROP_ACCESS_CODE_CREATED',
    resourceType: 'DropAccessCode',
    resourceId: created.id,
    summary: `إنشاء كود وصول للدروب ${drop.name}`,
    metadata: { dropId, accessCodeId: created.id, maxUses, expiresAt: expiresAt?.toISOString() || null },
  });

  return NextResponse.json({ ok: true, code: plainCode, accessCode: sanitizeCode(created) }, { status: 201 });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;

  const raw = await request.json().catch(() => null);
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الكود مطلوب' }, { status: 400 });

  const existing = await prisma.dropAccessCode.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الكود غير موجود' }, { status: 404 });

  const active = body.active === undefined ? existing.active : Boolean(body.active);
  const updated = await prisma.dropAccessCode.update({ where: { id }, data: { active } });

  await logActivity({
    adminId: admin.id,
    action: active ? 'DROP_ACCESS_CODE_UPDATED' : 'DROP_ACCESS_CODE_REVOKED',
    resourceType: 'DropAccessCode',
    resourceId: id,
    summary: active ? 'إعادة تفعيل كود وصول' : 'تعطيل كود وصول',
    metadata: { dropId: existing.dropId, active },
  });

  return NextResponse.json({ ok: true, accessCode: sanitizeCode(updated) });
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('drops.manage');
  if (!admin) return response;

  const id = new URL(request.url).searchParams.get('id') || '';
  if (!id) return NextResponse.json({ ok: false, error: 'معرّف الكود مطلوب' }, { status: 400 });
  const existing = await prisma.dropAccessCode.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ ok: false, error: 'الكود غير موجود' }, { status: 404 });

  await prisma.dropAccessCode.delete({ where: { id } });
  await logActivity({
    adminId: admin.id,
    action: 'DROP_ACCESS_CODE_REVOKED',
    resourceType: 'DropAccessCode',
    resourceId: id,
    summary: 'حذف كود وصول للدروب',
    metadata: { dropId: existing.dropId, deleted: true },
  });
  return NextResponse.json({ ok: true });
}
