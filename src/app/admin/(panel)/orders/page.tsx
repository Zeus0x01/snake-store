import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import OrdersClient from '@/components/admin/OrdersClient';

export const dynamic = 'force-dynamic';

export default async function AdminOrdersPage() {
  const auth = await requireAdminPage('orders.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return (
      <div className="ad-card">
        <div className="ad-empty">
          <b>غير مصرح</b>
          دورك الحالي لا يملك صلاحية عرض الطلبات.
        </div>
      </div>
    );
  }
  return <OrdersClient canEdit={hasPermission(auth.admin.role, 'orders.edit')} />;
}
