import { redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import ContentClient from '@/components/admin/ContentClient';

export const dynamic = 'force-dynamic';

export default async function AdminContentPage({
  searchParams,
}: {
  searchParams?: Promise<{ section?: string | string[] }>;
}) {
  const auth = await requireAdminPage('content.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية إدارة المحتوى.</div></div>;
  }
  const query = searchParams ? await searchParams : {};
  const rawSection = Array.isArray(query.section) ? query.section[0] : query.section;
  const sectionKey = rawSection ? String(rawSection).slice(0, 60) : undefined;
  const products = await prisma.product.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  return (
    <ContentClient
      canEdit={hasPermission(auth.admin.role, 'content.edit')}
      canMedia={hasPermission(auth.admin.role, 'media.manage')}
      products={products}
      initialSectionKey={sectionKey}
    />
  );
}
