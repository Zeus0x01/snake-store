import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import AdminLoginForm from '@/components/admin/AdminLoginForm';
import { getCurrentAdmin } from '@/lib/auth';
import '../../admin.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'دخول الإدارة — SNAKE',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#151714',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function AdminLoginPage() {
  const admin = await getCurrentAdmin();
  if (admin) redirect('/admin');
  return <AdminLoginForm />;
}
