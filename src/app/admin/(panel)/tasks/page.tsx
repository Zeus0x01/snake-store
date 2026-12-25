import { redirect } from 'next/navigation';
import { requireAdminPage } from '@/lib/auth';
import { hasPermission } from '@/lib/permissions';
import TasksClient from '@/components/admin/TasksClient';

export const dynamic = 'force-dynamic';

export default async function AdminTasksPage() {
  const auth = await requireAdminPage();
  if (!auth.authenticated) redirect('/admin/login');
  if (!auth.admin) return null;
  const canRead =
    hasPermission(auth.admin.role, 'operations.manage') ||
    hasPermission(auth.admin.role, 'orders.view') ||
    hasPermission(auth.admin.role, 'automation.view');
  if (!canRead) {
    return <div className="ad-card"><div className="ad-empty"><b>غير مصرح</b> لا تملك صلاحية عرض المهام.</div></div>;
  }
  return <TasksClient canManage={hasPermission(auth.admin.role, 'operations.manage')} />;
}
