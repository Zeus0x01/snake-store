import type { Metadata, Viewport } from 'next';
import { redirect } from 'next/navigation';
import AdminShell from '@/components/admin/AdminShell';
import { getCurrentAdmin } from '@/lib/auth';
import { permissionsFor, roleLabel } from '@/lib/permissions';
import '../admin.css';
import '../admin-mobile.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SNAKE Admin',
  description: 'لوحة تحكم متجر SNAKE',
  manifest: '/admin.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'SNAKE Admin',
  },
  icons: {
    icon: [{ url: '/icons/admin-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/icons/admin-192.png', sizes: '192x192', type: 'image/png' }],
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#151714',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
};

export default async function AdminPanelLayout({ children }: { children: React.ReactNode }) {
  const admin = await getCurrentAdmin();
  if (!admin) redirect('/admin/login');
  return (
    <AdminShell
      admin={{
        id: admin.id,
        name: admin.name,
        email: admin.email,
        role: admin.role,
        roleLabel: roleLabel(admin.role),
      }}
      permissions={permissionsFor(admin.role)}
    >
      {children}
    </AdminShell>
  );
}
