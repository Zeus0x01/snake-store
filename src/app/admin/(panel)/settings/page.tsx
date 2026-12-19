import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import SettingsClient from '@/components/admin/SettingsClient';

export const dynamic = 'force-dynamic';

export default async function AdminSettingsPage() {
  const auth = await requireAdminPage('settings.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> إعدادات المتجر متاحة للمالك فقط.</div></div>;
  }
  return <SettingsClient isOwner={hasPermission(auth.admin.role, 'users.manage')} currentUserId={auth.admin.id} />;
}
