import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import ActivityClient from '@/components/admin/ActivityClient';

export const dynamic = 'force-dynamic';

export default async function AdminActivityPage() {
  const auth = await requireAdminPage('activity.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض سجل النشاط.</div></div>;
  return <ActivityClient canClear={auth.admin?.role === 'OWNER'} />;
}
