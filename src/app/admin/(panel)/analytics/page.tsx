import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import AnalyticsClient from '@/components/admin/AnalyticsClient';

export const dynamic = 'force-dynamic';

export default async function AdminAnalyticsPage() {
  const auth = await requireAdminPage('analytics.view');
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.allowed) return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض التحليلات.</div></div>;
  return <AnalyticsClient />;
}
