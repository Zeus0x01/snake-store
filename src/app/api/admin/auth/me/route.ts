import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { permissionsFor } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi();
  if (!admin) return response;
  return NextResponse.json({
    ok: true,
    admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
    permissions: permissionsFor(admin.role),
    session: { expiresAt: admin.expiresAt instanceof Date ? admin.expiresAt.toISOString() : admin.expiresAt },
  });
}
