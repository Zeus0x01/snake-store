import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import StoreHeader from '@/components/StoreHeader';
import ViperLab from '@/components/lab/ViperLab';
import { getProducts } from '@/lib/products';
import './lab.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'LAB / VIPER 3D — SNAKE',
  description: 'مقارنة داخلية بين نموذج CLO ثلاثي الأبعاد وصورة VIPER.',
  robots: { index: false, follow: false },
};

export default async function LabPage() {
  const products = await getProducts();
  const viper = products.find((product) => product.slug === 'viper-hoodie');
  if (!viper) notFound();

  return <ViperLab product={viper} />;
}
