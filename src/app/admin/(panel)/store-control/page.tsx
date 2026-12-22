import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import StoreControlClient from '@/components/admin/StoreControlClient';

export const dynamic = 'force-dynamic';

export default async function AdminStoreControlPage() {
  const auth = await requireAdminPage('store.control');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed && !(auth.admin && hasPermission(auth.admin.role, 'settings.manage'))) {
    return (
      <div className="ad-card">
        <div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية التحكم في حالة المتجر.</div>
      </div>
    );
  }
  return <StoreControlClient />;
}
