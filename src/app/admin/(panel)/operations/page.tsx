import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import OperationsClient from '@/components/admin/OperationsClient';

export const dynamic = 'force-dynamic';

export default async function AdminOperationsPage() {
  const auth = await requireAdminPage();
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.admin) return null;
  const allowed =
    hasPermission(auth.admin.role, 'operations.manage') || hasPermission(auth.admin.role, 'orders.view');
  if (!allowed) {
    return (
      <div className="ad-card">
        <div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض التشغيل والشحن.</div>
      </div>
    );
  }
  return <OperationsClient canManage={hasPermission(auth.admin.role, 'operations.manage')} />;
}
