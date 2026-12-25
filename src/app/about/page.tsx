import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const metadata = {
  title: 'ABOUT — SNAKE',
  description: 'SNAKE — علامة ملابس من القاهرة بإصدارات محدودة وتفاصيل مدروسة.',
};

const STATEMENTS = [
  {
    title: 'المنتج أولًا',
    body: 'نهتم بقَصّة القطعة وتفاصيل تجميعها وجودة إنهائها. الشكل النهائي وتجربة الاستخدام اليومية هما ما يعبّران عن العلامة.',
  },
  {
    title: 'إصدار محدود',
    body: 'DROP 01 يضم أربع قطع: هودي زيب بسوستة واحدة بثلاثة ألوان (أسود، رمادي، برجندي)، هودي زيب برجندي بسوستتين، وطقمان كاملان. نعرض كل قطعة بشكل مستقل بصورة وتفاصيل واضحة، والكميات محدودة.',
  },
  {
    title: 'من القاهرة',
    body: 'نصمّم الإصدارات ونعرضها من القاهرة، مع تركيز على وضوح المقاسات وسهولة الطلب عبر InstaPay والتوصيل داخل مصر.',
  },
];

export const dynamic = 'force-dynamic';

export default async function AboutPage() {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main id="main-content" className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">ABOUT — SNAKE / CAIRO</div>
          <h1 className="lb-title">تصميم هادئ. تفاصيل مدروسة.</h1>
          <p className="lb-lead">
            SNAKE علامة ملابس من القاهرة. نطوّر إصدارات محدودة نركّز فيها على القَصّة والتفاصيل والاستخدام اليومي،
            بعيدًا عن الزخرفة الزائدة.
          </p>
        </div>

        {STATEMENTS.map((s, i) => (
          <section key={s.title} className="about-row">
            <span className="about-idx">{String(i + 1).padStart(2, '0')}</span>
            <h2>{s.title}</h2>
            <p>{s.body}</p>
          </section>
        ))}

        <div className="st-section">
          <Link className="st-btn" href="/shop">
            استعرض المجموعة
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
