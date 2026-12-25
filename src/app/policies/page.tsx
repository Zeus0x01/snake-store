import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { instapayConfig } from '@/lib/instapay';
import StoreStatusPage from '@/components/StoreStatusPage';
import { toPublicStoreControlShape } from '@/lib/store-control';
import { getStorefrontGate } from '@/server/store-control';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'POLICIES — SNAKE',
  description: 'سياسات الشحن والاستبدال والدفع والخصوصية في SNAKE.',
};

export default async function PoliciesPage() {
  const gate = await getStorefrontGate();
  if (!gate.allowed) return <StoreStatusPage mode={gate.mode} control={toPublicStoreControlShape(gate.control)} />;

  const pay = instapayConfig();
  const paymentInstruction =
    pay?.kind === 'handle'
      ? `بعد تأكيد الطلب، حوّل المبلغ إلى حساب InstaPay: ${pay.handle} واكتب رقم الطلب في الملاحظات.`
      : pay?.kind === 'link'
        ? 'بعد تأكيد الطلب، استخدم رابط الدفع الظاهر في صفحة الطلب لتحويل المبلغ، واكتب رقم الطلب في الملاحظات.'
        : 'بعد تأكيد الطلب، ستظهر تعليمات التحويل في صفحة الطلب.';

  const SECTIONS = [
    {
      title: 'SHIPPING',
      body: [
        'توصيل القاهرة والجيزة 60 جنيه، وباقي المحافظات 90 جنيه.',
        'الشحن مجاني للطلبات من 2,500 جنيه.',
        'تتم تجهيز الطلبات خلال 24–48 ساعة من تأكيد الدفع.',
      ],
    },
    {
      title: 'RETURNS & EXCHANGE',
      body: [
        'الاستبدال متاح خلال 14 يومًا من الاستلام.',
        'يجب أن تكون القطعة بحالتها الأصلية، غير مستخدمة، مع البطاقة والغلاف.',
        'القطع المخفضة أو المخصصة غير قابلة للاستبدال.',
      ],
    },
    {
      title: 'PAYMENT',
      body: [
        'الدفع عبر InstaPay هو الطريقة الوحيدة المتاحة حاليًا لجميع الطلبات.',
        paymentInstruction,
        'يبقى الطلب بحالة «بانتظار الدفع» حتى نراجع التحويل ونؤكده يدويًا.',
        'جميع الأسعار بالجنيه المصري.',
      ],
    },
    {
      title: 'PRIVACY',
      body: [
        'نجمع الاسم ورقم الهاتف والعنوان لتنفيذ الطلب والتواصل بشأنه.',
        'لا تُباع بياناتك أو تُشارك مع أطراف ثالثة إلا لأغراض التوصيل.',
        'يمكنك طلب حذف بياناتك في أي وقت عبر التواصل معنا.',
      ],
    },
  ];

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main id="main-content" className="st-wrap">
        <header className="lb-hero">
          <div className="st-kicker">POLICIES — SNAKE</div>
          <h1 className="lb-title">الوضوح أولًا.</h1>
          <p className="lb-lead">سياسات واضحة للشحن والاستبدال والدفع والخصوصية.</p>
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
