import { notFound, redirect } from 'next/navigation';
import { prisma } from '@/lib/db';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import CustomerDetailClient from '@/components/admin/CustomerDetailClient';

export const dynamic = 'force-dynamic';

export default async function AdminCustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminPage('customers.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض العملاء.</div></div>;
  }
  const { id } = await params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      orders: { orderBy: { createdAt: 'desc' }, include: { items: true, refunds: { select: { amount: true } } } },
      notes: { orderBy: { createdAt: 'desc' }, include: { admin: { select: { name: true } } } },
      redemptions: { orderBy: { createdAt: 'desc' }, include: { discount: { select: { code: true } } } },
      abandonedCarts: { orderBy: { lastActivityAt: 'desc' } },
    },
  });
  if (!customer) notFound();
  const plain = JSON.parse(JSON.stringify(customer));
  return <CustomerDetailClient initial={plain} canEdit={hasPermission(auth.admin.role, 'customers.edit')} />;
}
