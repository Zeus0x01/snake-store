import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import DiscountsClient from '@/components/admin/DiscountsClient';

export const dynamic = 'force-dynamic';

export default async function AdminDiscountsPage() {
  const auth = await requireAdminPage('discounts.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> دورك الحالي لا يملك صلاحية إدارة الكوبونات.</div></div>;
  }
  return <DiscountsClient />;
}
