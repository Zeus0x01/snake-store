import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import { getProducts } from '@/lib/products';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'JOURNAL — SNAKE',
  description: 'مجلة SNAKE — اللوكبوك والحملات وقصص الدروبات.',
};

export default async function JournalPage() {
  const products = await getProducts();
  const img = (i: number) => products[i]?.images[0] || '/img/viper-hero.webp';

  const entries = [
    {
      href: '/lookbook',
      title: 'LOOKBOOK',
      ar: 'اللوكبوك',
      desc: 'القطع الستة في صور تحريرية كاملة — دوس على أي صورة وهتروح لصفحتها.',
      src: img(1),
      alt: 'لوكبوك DROP 01',
    },
    {
      href: '/campaigns',
      title: 'CAMPAIGNS',
      ar: 'الحملات',
      desc: 'المدينة التقيلة — أول حملة لـSNAKE من شوارع القاهرة.',
      src: '/img/viper-hero.webp',
      alt: 'حملة DROP 01',
    },
    {
      href: '/drops',
      title: 'DROPS',
      ar: 'الدروبات',
      desc: 'DROP 01 الحالي في الأرشيف، والجاي في الطريق.',
      src: img(2),
      alt: 'دروبات SNAKE',
    },
    {
      href: '/about',
      title: 'ABOUT',
      ar: 'البراند',
      desc: 'مفيش لوجو. فيه لبس — فلسفة SNAKE في اختيار القطع المحدودة.',
      src: '/img/fabric.webp',
      alt: 'خامة SNAKE',
    },
  ];

  return (
    <div className="st">
      <StoreHeader />
      <div className="st-wrap">
        <div className="lb-hero">
          <div className="st-kicker">JOURNAL — SNAKE EDITORIAL</div>
          <h1 className="lb-title">المجلة.</h1>
          <p className="lb-lead">قصص الدروبات والحملات واللوكبوك في مكان واحد.</p>
        </div>

        <div className="journal-list">
          {entries.map((e, i) => (
            <Link key={e.href} href={e.href} className={'journal-row' + (i % 2 === 1 ? ' flip' : '')} data-reveal>
              <span className="journal-img">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={e.src} alt={e.alt} loading={i < 2 ? 'eager' : 'lazy'} />
              </span>
              <span className="journal-body">
                <span className="mono">{e.title}</span>
                <b>{e.ar}</b>
                <em>{e.desc}</em>
              </span>
            </Link>
          ))}
        </div>
      </div>
      <SiteFooter />
    </div>
  );
}
