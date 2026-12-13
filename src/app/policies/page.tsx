import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';

export const metadata = {
  title: 'POLICIES — SNAKE',
  description: 'الشحن والاستبدال والخصوصية في SNAKE.',
};

const SECTIONS = [
  {
    title: 'SHIPPING',
    body: [
      'توصيل القاهرة والجيزة 60 جنيه، وباقي المحافظات 90 جنيه.',
      'الشحن مجاني على الطلبات فوق 2,500 جنيه.',
      'الطلبات بتتجهز خلال 24–48 ساعة من التأكيد.',
    ],
  },
  {
    title: 'RETURNS & EXCHANGE',
    body: [
      'الاستبدال متاح خلال 14 يوم من الاستلام.',
      'القطعة لازم تكون ما اتلبستش، واللزقة والغلاف الأصلي موجودين.',
      'القطع المخفضة أو المخصصة غير قابلة للاستبدال.',
    ],
  },
  {
    title: 'PAYMENT',
    body: [
      'الدفع عند الاستلام متاح على كل طلبات DROP 01.',
      'الدفع بالكارت هيتم تفعيله قريبًا.',
      'الأسعار بالجنيه المصري وبتشمل الضرائب المطبقة.',
    ],
  },
  {
    title: 'PRIVACY',
    body: [
      'بنجمع الاسم ورقم الموبايل والعنوان عشان ننفّذ الطلب ونتواصل معاك.',
      'بياناتك مش بتتباع أو بتتشارك مع أي طرف تالت لغير أغراض التوصيل.',
      'تقدر تطلب حذف بياناتك في أي وقت من صفحة السلة أو واتساب.',
    ],
  },
];

export default function PoliciesPage() {
  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main className="st-wrap">
        <header className="lb-hero">
          <div className="st-kicker">POLICIES — SNAKE</div>
          <h1 className="lb-title">الوضوح أولًا.</h1>
          <p className="lb-lead">كل حاجة عن الشحن، الاستبدال، الدفع، والخصوصية — من غير كلام زيادة.</p>
        </header>

        {SECTIONS.map((s, i) => (
          <section className="about-row" key={s.title}>
            <span className="about-idx">{String(i + 1).padStart(2, '0')}</span>
            <h2>{s.title}</h2>
            {s.body.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
