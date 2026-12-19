import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import NotificationsClient from '@/components/admin/NotificationsClient';

export const dynamic = 'force-dynamic';

export default async function AdminNotificationsPage() {
  const auth = await requireAdminPage('notifications.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض الإشعارات.</div></div>;
  return <NotificationsClient />;
}
