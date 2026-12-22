import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import AbandonedCartsClient from '@/components/admin/AbandonedCartsClient';

export const dynamic = 'force-dynamic';

export default async function AdminAbandonedCartsPage() {
  const auth = await requireAdminPage('customers.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض العملاء.</div></div>;
  }
  return <AbandonedCartsClient canEdit={hasPermission(auth.admin.role, 'customers.edit')} />;
}
