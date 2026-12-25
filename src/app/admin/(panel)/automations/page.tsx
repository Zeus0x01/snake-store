import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import AutomationsClient from '@/components/admin/AutomationsClient';

export const dynamic = 'force-dynamic';

export default async function AdminAutomationsPage() {
  const auth = await requireAdminPage('automation.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض الأتمتة.</div></div>;
  }
  return <AutomationsClient canManage={hasPermission(auth.admin.role, 'automation.manage')} />;
}
