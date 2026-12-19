import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import NewsletterClient from '@/components/admin/NewsletterClient';

export const dynamic = 'force-dynamic';

export default async function AdminNewsletterPage() {
  const auth = await requireAdminPage('customers.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض قائمة النشرة.</div></div>;
  }
  return <NewsletterClient canEdit={hasPermission(auth.admin.role, 'customers.edit')} />;
}
