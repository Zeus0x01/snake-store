import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import MarketingClient from '@/components/admin/MarketingClient';

export const dynamic = 'force-dynamic';

export default async function AdminMarketingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requireAdminPage('meta.view');
  if (!auth.authenticated || !auth.admin) redirect('/admin/login');
  if (!auth.allowed) {
    return (
      <div className="ad-card">
        <div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض تكامل Meta.</div>
      </div>
    );
  }
  const params = await searchParams;
  const rawNotice = params.meta;
  const notice = Array.isArray(rawNotice) ? rawNotice[0] : rawNotice;
  return (
    <MarketingClient
      permissions={{ canManage: hasPermission(auth.admin.role, 'meta.manage') }}
      initialNotice={notice}
    />
  );
}
