import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import InventoryClient from '@/components/admin/InventoryClient';

export const dynamic = 'force-dynamic';

export default async function AdminInventoryPage() {
  const auth = await requireAdminPage('inventory.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض المخزون.</div></div>;
  }
  return <InventoryClient canEdit={hasPermission(auth.admin.role, 'inventory.edit')} />;
}
