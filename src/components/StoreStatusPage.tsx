import { Cairo } from 'next/font/google';
import { getSetting } from '@/server/settings';
import StoreAccessForm from '@/components/StoreAccessForm';
import ComingSoonCountdown from '@/components/ComingSoonCountdown';
import ComingSoonSignupForm from '@/components/ComingSoonSignupForm';
import { toPublicStoreControlShape, type PublicStoreControl, type StoreMode } from '@/lib/store-control';

const cairo = Cairo({ subsets: ['arabic', 'latin'], weight: ['400', '600', '900'] });

function safeMediaUrl(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.protocol === 'http:' || url.protocol === 'https:') return trimmed;
  } catch {
    return null;
  }
  return null;
}

export default async function StoreStatusPage({
  mode,
  control,
}: {
  mode: StoreMode | string;
  control: PublicStoreControl | null;
}) {
  const pub = control ?? toPublicStoreControlShape(null);
  const activeMode = (typeof mode === 'string' && mode.trim() ? mode.trim().toUpperCase() : pub.mode) as StoreMode;

  const [website, general] = await Promise.all([
    getSetting<any>('website'),
    getSetting<any>('general'),
  ]);
  const instagramUrl = typeof website?.instagramUrl === 'string' ? website.instagramUrl : '';
  const contactNumber = typeof general?.contactPhone === 'string' ? general.contactPhone : '';

  const isDark = activeMode === 'OFFLINE' || activeMode === 'PASSWORD_PROTECTED';
  const bg = activeMode === 'OFFLINE' ? '#131210' : activeMode === 'PASSWORD_PROTECTED' ? '#3d1a36' : '#f2f1ec';
  const fg = activeMode === 'OFFLINE' ? '#f2f1ec' : activeMode === 'PASSWORD_PROTECTED' ? '#ffffff' : '#131210';
  const muted = activeMode === 'OFFLINE' ? 'rgba(242,241,236,0.7)' : activeMode === 'PASSWORD_PROTECTED' ? 'rgba(255,255,255,0.75)' : 'rgba(19,18,16,0.65)';
  const logo = isDark ? '/img/brand/snake-logo-white.png' : '/img/brand/snake-logo-black.png';

  let title = 'المتجر مغلق حاليًا';
  let message = 'المتجر غير متاح حاليًا. يرجى العودة لاحقًا.';
  if (activeMode === 'MAINTENANCE') {
    title = pub.maintenanceTitle || 'بنظبّط حاجة وراجعين';
    message = pub.maintenanceMessage || 'الموقع في صيانة قصيرة. جرّب تاني بعد شوية.';
  } else if (activeMode === 'COMING_SOON') {
    title = pub.comingSoonTitle || 'الدروب الجاي قرّب';
    message = pub.comingSoonMessage || 'قطع محدودة. سجّل وهنبعتلك أول ما نفتح.';
  } else if (activeMode === 'EMERGENCY') {
    title = pub.emergencyTitle || 'المتجر متوقف مؤقتًا';
    message = pub.emergencyMessage || `وقّفنا الطلبات لحد ما نحل المشكلة. لو عندك طلب، كلّمنا على ${contactNumber || '...'}.`;
  } else if (activeMode === 'PASSWORD_PROTECTED') {
    title = 'دخول خاص';
    message = 'ادخل كلمة المرور علشان تشوف الدروب.';
  } else if (activeMode === 'OFFLINE') {
    title = 'المتجر مقفول حاليًا';
    message = 'مش بنستقبل طلبات دلوقتي. تابعنا على إنستجرام علشان تعرف هنفتح إمتى.';
  }

  const mediaUrl = activeMode === 'COMING_SOON' ? safeMediaUrl(pub.comingSoonMediaUrl) : null;
  const dropAt = activeMode === 'COMING_SOON' ? pub.comingSoonDropAt : null;

  const label =
    activeMode === 'MAINTENANCE'
      ? 'MAINTENANCE'
      : activeMode === 'OFFLINE'
      ? 'STORE CLOSED'
      : activeMode === 'PASSWORD_PROTECTED'
      ? 'PRIVATE ACCESS'
      : activeMode === 'EMERGENCY'
      ? 'TEMPORARILY PAUSED'
      : 'NEXT DROP';

  return (
    <div
      className={cairo.className}
      dir="rtl"
      lang="ar"
      style={{
        minHeight: '100vh',
        background: bg,
        color: fg,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <style>{`
        .ss-coming { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; align-items: stretch; }
        @media (max-width: 720px) { .ss-coming { grid-template-columns: 1fr; } }
        .ss-coming img { width: 100%; height: 100%; min-height: 320px; object-fit: cover; display: block; }
        .ss-link { color: inherit; text-decoration: underline; text-underline-offset: 4px; }
      `}</style>

      <div style={{ padding: '28px 20px 8px', textAlign: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt="SNAKE" style={{ height: 34, width: 'auto', display: 'inline-block' }} />
      </div>

      <main
        id="main-content"
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px 20px 40px',
        }}
      >
        <div style={{ width: '100%', maxWidth: 520, textAlign: 'center' }}>
          {activeMode === 'COMING_SOON' ? (
            <div className="ss-coming">
              <div style={{ overflow: 'hidden', border: `1px solid ${fg}` }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl || '/hoodie.jpg'} alt="" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', textAlign: 'start' }}>
                <div style={{ fontSize: 11, letterSpacing: '0.18em', fontWeight: 600, color: muted, marginBottom: 12 }}>{label}</div>
                <h1 style={{ fontSize: 'clamp(30px, 6vw, 46px)', fontWeight: 900, lineHeight: 1.05, margin: 0 }}>{title}</h1>
                <p style={{ marginTop: 14, fontSize: 15, lineHeight: 1.7, color: muted }}>{message}</p>
                <ComingSoonCountdown dropAt={dropAt} />
                <ComingSoonSignupForm />
              </div>
            </div>
          ) : (
            <>
              <div style={{ fontSize: 11, letterSpacing: '0.18em', fontWeight: 600, color: muted, marginBottom: 16 }}>{label}</div>
              <h1 style={{ fontSize: 'clamp(34px, 7vw, 52px)', fontWeight: 900, lineHeight: 1.05, margin: 0 }}>{title}</h1>
              <p style={{ marginTop: 18, fontSize: 16, lineHeight: 1.7, color: muted }}>{message}</p>

              {activeMode === 'PASSWORD_PROTECTED' && (
                <div style={{ marginTop: 24 }}>
                  <StoreAccessForm />
                </div>
              )}

              {(activeMode === 'MAINTENANCE' || activeMode === 'OFFLINE' || activeMode === 'EMERGENCY') && (
                <div style={{ marginTop: 28 }}>
                  <a className="ss-link" href="/track-order" style={{ fontSize: 14, fontWeight: 600 }}>
                    تتبّع طلبك
                  </a>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      <footer style={{ padding: '20px', textAlign: 'center', fontSize: 13 }}>
        {instagramUrl ? (
          <a className="ss-link" href={instagramUrl} target="_blank" rel="noreferrer" style={{ color: fg }}>
            Instagram
          </a>
        ) : null}
      </footer>
    </div>
  );
}