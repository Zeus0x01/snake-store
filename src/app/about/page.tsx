import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';

export const metadata = {
  title: 'ABOUT — SNAKE',
  description: 'SNAKE — ستريت وير من القاهرة. قطع أقل، وزن أكتر.',
};

const STATEMENTS = [
  {
    title: 'القطعة هي العلامة',
    body: 'مش هتلاقي حيّة مرسومة على صدرك. العلامة في وزن القطن، وقصة الكتف، والخياطة اللي بتبان من جوه — القطعة نفسها هي التوقيع.',
  },
  {
    title: 'إصدار صغير',
    body: 'DROP 01 فيه قطعتين بس: VIPER وCOLD BLOOD. كمية محدودة، من غير تكرار. لما تخلص، بنقفل الإصدار وبنبدأ اللي بعده.',
  },
  {
    title: 'من القاهرة',
    body: 'SNAKE براند ستريت وير مصري، صُمم في القاهرة للبس اليومي الثقيل: أوفرسايز حقيقي، خامات تقيلة، وتفاصيل مفيهاش زينة زيادة.',
  },
];

export default function AboutPage() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">ABOUT — SNAKE / CAIRO</div>
          <h1 className="lb-title">مفيش لوجو. فيه لبس.</h1>
          <p className="lb-lead">
            SNAKE مش شعار بيتلبس. دي طريقة في اللبس: قطن تقيل، قصة واسعة، ونضافة في التفاصيل من جوه لبره.
          </p>
        </div>

        <div className="about-img">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/img/fabric.webp" alt="خامة SNAKE الثقيلة" loading="lazy" />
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
            شوف الدروب الحالي
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
