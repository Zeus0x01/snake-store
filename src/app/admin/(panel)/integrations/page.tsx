import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import IntegrationsClient from '@/components/admin/IntegrationsClient';

export const dynamic = 'force-dynamic';

export default async function AdminIntegrationsPage() {
  const auth = await requireAdminPage('integrations.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض التكاملات.</div></div>;
  }
  return <IntegrationsClient canManage={Boolean(auth.admin?.role === 'OWNER' || auth.admin?.role === 'MANAGER')} />;
}
