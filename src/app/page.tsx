import Prototype from '@/components/Prototype';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const products = await getProducts();
  return <Prototype products={products} />;
}
