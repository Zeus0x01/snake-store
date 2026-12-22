import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import MediaClient from '@/components/admin/MediaClient';

export const dynamic = 'force-dynamic';

export default async function AdminMediaPage() {
  const auth = await requireAdminPage('media.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed || !auth.admin) {
    return (
      <div className="ad-card">
        <div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية إدارة مكتبة الوسائط.</div>
      </div>
    );
  }
  return <MediaClient />;
}
