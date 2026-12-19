import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import ProductsClient from '@/components/admin/ProductsClient';

export const dynamic = 'force-dynamic';

export default async function AdminProductsPage() {
  const auth = await requireAdminPage('products.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض المنتجات.</div></div>;
  }
  return <ProductsClient canEdit={hasPermission(auth.admin.role, 'products.edit')} />;
}
