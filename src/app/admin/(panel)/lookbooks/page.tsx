import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import LookbooksClient from '@/components/admin/LookbooksClient';

export const dynamic = 'force-dynamic';

export default async function AdminLookbooksPage() {
  const auth = await requireAdminPage('lookbooks.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية إدارة اللوك بوك.</div></div>;
  return <LookbooksClient />;
}
