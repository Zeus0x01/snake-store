import StoreHeader from '@/components/StoreHeader';
import AdminLogin from '@/components/AdminLogin';
import AdminPanel from '@/components/AdminPanel';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';
import { CATALOG_IDS } from '@/lib/catalog';
import { toAdminProduct } from '@/lib/admin-types';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'الإدارة — SNAKE',
  robots: { index: false, follow: false },
};

export default async function AdminPage() {
  if (!(await isAdmin())) {
    return (
      <div className="st">
        <StoreHeader />
        <div className="st-wrap">
          <AdminLogin />
        </div>
      </div>
    );
  }

  const [orders, products] = await Promise.all([
    prisma.order.findMany({ orderBy: { createdAt: 'desc' }, include: { items: true }, take: 200 }),
    prisma.product.findMany({
      where: { id: { in: [...CATALOG_IDS] } },
      orderBy: [{ hot: 'desc' }, { createdAt: 'asc' }],
      include: { sizes: true },
    }),
  ]);

  const orderData = orders.map((o) => ({
    id: o.id,
    number: o.number,
    status: o.status,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    total: o.total,
    customerName: o.customerName,
    phone: o.phone,
    city: o.city,
    address: o.address,
    createdAt: o.createdAt.toISOString(),
    items: o.items.map((it) => ({ id: it.id, name: it.name, size: it.size, qty: it.qty })),
  }));

  const productData = products.map(toAdminProduct);

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <AdminPanel orders={orderData} products={productData} />
      </div>
    </div>
  );
}
