import { notFound } from 'next/navigation';
import DropLanding from '@/components/DropLanding';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';
import { getPublicDrop } from '@/server/drops';
import '@/app/drop.css';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await getPublicDrop(slug);
  if (!data) return { title: 'الدروب غير متاح — SNAKE' };
  return {
    title: `${data.drop.name} — SNAKE DROP ${String(data.drop.number).padStart(2, '0')}`,
    description: data.drop.description || undefined,
  };
}

export default async function DropPage({ params }: { params: Promise<{ slug: string }> }) {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const { slug } = await params;
  const data = await getPublicDrop(slug);
  if (!data) notFound();

  return (
    <DropLanding
      drop={data.drop}
      products={data.products}
      access={data.access}
      now={data.now}
    />
  );
}
