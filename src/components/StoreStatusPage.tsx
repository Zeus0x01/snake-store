import Link from 'next/link';
import StoreHeader from '@/components/StoreHeader';
import SiteFooter from '@/components/SiteFooter';
import StoreAccessForm from '@/components/StoreAccessForm';
import { toPublicStoreControlShape, type PublicStoreControl, type StoreMode } from '@/lib/store-control';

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

export default function StoreStatusPage({
  mode,
  control,
}: {
  mode: StoreMode | string;
  control: PublicStoreControl | null;
}) {
  // Always render from the sanitized public shape: the full StoreControl row
  // (incl. passwordHash) is never passed to this component's client children.
  const pub = control ?? toPublicStoreControlShape(null);
  const activeMode = (typeof mode === 'string' && mode.trim() ? mode.trim().toUpperCase() : pub.mode) as StoreMode;

  let title = 'المتجر مغلق حاليًا';
  let message = 'المتجر غير متاح حاليًا. يرجى العودة لاحقًا.';
  if (activeMode === 'MAINTENANCE') {
    title = pub.maintenanceTitle || 'نعمل على صيانة المتجر';
    message = pub.maintenanceMessage || 'سنعود قريبًا. شكرًا لصبركم.';
  } else if (activeMode === 'COMING_SOON') {
    title = pub.comingSoonTitle || 'قريبًا في SNAKE';
    message = pub.comingSoonMessage || 'نجهّز شيئًا جديدًا. ترقّبوا الإطلاق.';
  } else if (activeMode === 'EMERGENCY') {
    title = pub.emergencyTitle || 'المتجر متوقف مؤقتًا';
    message = pub.emergencyMessage || 'نواجه مشكلة تقنية ونعمل على حلّها. يرجى المحاولة لاحقًا.';
  } else if (activeMode === 'PASSWORD_PROTECTED') {
    title = 'المتجر محمي بكلمة مرور';
    message = 'أدخل كلمة مرور المتجر للمتابعة.';
  }

  const mediaUrl = activeMode === 'COMING_SOON' ? safeMediaUrl(pub.comingSoonMediaUrl) : null;

  return (
    <div className="st st-dark-page">
      <StoreHeader />
      <main id="main-content" className="st-wrap">
        <div className="lb-hero" style={{ textAlign: 'center' }}>
          <div className="st-kicker">SNAKE / {activeMode}</div>
          <h1 className="lb-title">{title}</h1>
          <p className="lb-lead" style={{ whiteSpace: 'pre-line', marginInline: 'auto' }}>
            {message}
          </p>
        </div>

        {mediaUrl && (
          <div style={{ maxWidth: 640, margin: '0 auto 8px' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={mediaUrl} alt="" style={{ width: '100%', height: 'auto', display: 'block' }} />
          </div>
        )}

        {activeMode === 'PASSWORD_PROTECTED' ? <StoreAccessForm /> : null}

        <div className="st-section" style={{ textAlign: 'center' }}>
          <Link className="st-btn st-btn--ghost" href="/admin/login">
            دخول الإدارة
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
