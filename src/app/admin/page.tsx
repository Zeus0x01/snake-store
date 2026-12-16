import StoreHeader from '@/components/StoreHeader';
import AdminLogin from '@/components/AdminLogin';
import AdminPanel from '@/components/AdminPanel';
import { isAdmin } from '@/lib/admin';
import { prisma } from '@/lib/db';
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

  const [orders, products, subscribers] = await Promise.all([
    prisma.order.findMany({ orderBy: { createdAt: 'desc' }, include: { items: true }, take: 1000 }),
    prisma.product.findMany({
      orderBy: [{ active: 'desc' }, { hot: 'desc' }, { createdAt: 'asc' }],
      include: { sizes: true },
    }),
    prisma.newsletter.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }),
  ]);

  const orderData = orders.map((o) => ({
    id: o.id,
    number: o.number,
    status: o.status,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    paymentRef: o.paymentRef,
    subtotal: o.subtotal,
    shipping: o.shipping,
    total: o.total,
    customerName: o.customerName,
    phone: o.phone,
    email: o.email,
    city: o.city,
    address: o.address,
    notes: o.notes,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
    items: o.items.map((it) => ({
      id: it.id,
      productId: it.productId,
      name: it.name,
      size: it.size,
      color: it.color,
      price: it.price,
      qty: it.qty,
      image: it.image,
    })),
  }));

  const productData = products.map(toAdminProduct);
  const subscriberData = subscribers.map((s) => ({
    id: s.id,
    email: s.email,
    createdAt: s.createdAt.toISOString(),
  }));

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <AdminPanel orders={orderData} products={productData} subscribers={subscriberData} />
      </div>
    </div>
  );
}
