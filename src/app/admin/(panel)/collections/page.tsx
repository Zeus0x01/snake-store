import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import CollectionsClient from '@/components/admin/CollectionsClient';

export const dynamic = 'force-dynamic';

export default async function AdminCollectionsPage() {
  const auth = await requireAdminPage('collections.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية إدارة المجموعات.</div></div>;
  return <CollectionsClient />;
}
