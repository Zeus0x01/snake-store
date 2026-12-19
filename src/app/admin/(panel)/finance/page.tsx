import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import FinanceClient from '@/components/admin/FinanceClient';

export const dynamic = 'force-dynamic';

export default async function AdminFinancePage() {
  const auth = await requireAdminPage('finance.view');
  if (!auth.authenticated || !auth.admin) redirect('/admin/login');
  if (!auth.allowed) {
    return (
      <div className="ad-card">
        <div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض البيانات المالية.</div>
      </div>
    );
  }
  const role = auth.admin.role;
  return (
    <FinanceClient
      permissions={{
        canExpenses: hasPermission(role, 'finance.expenses'),
        canCapital: hasPermission(role, 'finance.capital'),
        canManage: hasPermission(role, 'finance.manage'),
        canExport: hasPermission(role, 'finance.export'),
      }}
    />
  );
}
