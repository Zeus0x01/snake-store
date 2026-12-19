import { notFound, redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import { getOrderById } from '@/server/orders';
import OrderDetailClient from '@/components/admin/OrderDetailClient';

export const dynamic = 'force-dynamic';

export default async function AdminOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminPage('orders.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return (
      <div className="ad-card">
        <div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض الطلبات.</div>
      </div>
    );
  }
  const { id } = await params;
  const order = await getOrderById(id);
  if (!order) notFound();
  const { accessToken: _token, ...rest } = order;
  void _token;
  const plain = JSON.parse(JSON.stringify(rest));
  return (
    <OrderDetailClient
      initialOrder={plain}
      canEdit={hasPermission(auth.admin.role, 'orders.edit')}
      canRefund={hasPermission(auth.admin.role, 'finance.manage')}
    />
  );
}
