import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import DropsClient from '@/components/admin/DropsClient';

export const dynamic = 'force-dynamic';

export default async function AdminDropsPage() {
  const auth = await requireAdminPage('drops.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية إدارة الدروبّات.</div></div>;
  return <DropsClient />;
}
