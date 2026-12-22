import { redirect } from 'next/navigation';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'دخول المتجر — SNAKE' };

export default async function StoreAccessPage() {
  const gate = await getStorefrontGate();
  if (gate.allowed) redirect('/');
  return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;
}
