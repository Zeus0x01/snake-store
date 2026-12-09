import StoreHeader from '@/components/StoreHeader';
import AdminLogin from '@/components/AdminLogin';
import AdminPanel from '@/components/AdminPanel';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'الإدارة — SNAKE' };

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
    prisma.product.findMany({ orderBy: { createdAt: 'asc' }, include: { sizes: true } }),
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

  const productData = products.map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    sizes: p.sizes
      .slice()
      .sort((a, b) => ['S', 'M', 'L', 'XL'].indexOf(a.size) - ['S', 'M', 'L', 'XL'].indexOf(b.size))
      .map((s) => ({ size: s.size, stock: s.stock })),
  }));

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <AdminPanel orders={orderData} products={productData} />
      </div>
    </div>
  );
}
