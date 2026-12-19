import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import CustomersClient from '@/components/admin/CustomersClient';

export const dynamic = 'force-dynamic';

export default async function AdminCustomersPage() {
  const auth = await requireAdminPage('customers.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض العملاء.</div></div>;
  }
  return <CustomersClient />;
}
