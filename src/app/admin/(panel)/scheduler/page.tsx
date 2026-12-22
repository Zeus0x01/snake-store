import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import SchedulerClient from '@/components/admin/SchedulerClient';

export const dynamic = 'force-dynamic';

export default async function AdminSchedulerPage() {
  const auth = await requireAdminPage('scheduler.manage');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية إدارة جدولة الإطلاق.</div></div>;
  return <SchedulerClient />;
}
