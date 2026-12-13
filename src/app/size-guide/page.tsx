import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { getProducts } from '@/lib/products';
import { SIZE_GUIDE, SIZE_GUIDE_LABELS, SIZE_TIPS } from '@/lib/size-guide';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'SIZE GUIDE — SNAKE',
  description: 'جدول مقاسات SNAKE DROP 01 — العرض × الطول بالسنتيمتر.',
};

export default async function SizeGuidePage() {
  const products = await getProducts();
  const activeTypes = new Set(products.map((p) => p.sizeLabel));
  const guides = Object.entries(SIZE_GUIDE).filter(([type]) => activeTypes.has(type));

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">SIZE GUIDE — DROP 01</div>
          <h1 className="lb-title">جدول المقاسات.</h1>
          <p className="lb-lead">المقاسات بالسنتيمتر (العرض × الطول). القطع أوفرسايز — لو بين مقاسين، اختار الأكبر.</p>
        </div>

        {guides.map(([type, rows]) => (
          <section key={type} className="sg-block">
            <h2>
              {SIZE_GUIDE_LABELS[type] || type} <span className="mono">{type}</span>
            </h2>
            <div className="st-table-wrap">
              <table className="st-table sg-table">
                <thead>
                  <tr>
                    <th>المقاس</th>
                    <th>العرض × الطول (سم)</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(rows).map(([size, val]) => (
                    <tr key={size}>
                      <td>
                        <b>{size}</b>
                      </td>
                      <td>{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        <section className="sg-block">
          <h2>إزاي تقيس؟</h2>
          <ul className="sg-tips">
            {SIZE_TIPS.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="st-note">مش متأكد من مقاسك؟ ابعتلنا على واتساب من صفحة السلة وهنساعدك تختار.</p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
