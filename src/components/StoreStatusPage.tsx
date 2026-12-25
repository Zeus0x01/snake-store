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
      <main
        id="main-content"
        className="st-wrap"
        style={{
          minHeight: '82vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background:
            'radial-gradient(circle at 20% 10%, rgba(23,22,19,0.05), transparent 42%), radial-gradient(circle at 80% 90%, rgba(23,22,19,0.04), transparent 46%)',
        }}
      >
        <div
          style={{
          width: '100%',
          maxWidth: 640,
          padding: 'clamp(40px, 7vw, 72px)',
          border: '1px solid var(--snk-line)',
          background: 'var(--snk-paper)',
          boxShadow: '0 32px 80px rgba(23,22,19,0.07)',
          textAlign: 'center',
          position: 'relative',
        }}
      >
          <div
            aria-hidden
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background:
                'radial-gradient(circle at 50% 0%, rgba(23,22,19,0.04), transparent 55%)',
            }}
          />
          <div style={{ position: 'relative' }}>
          <div className="st-kicker" style={{ marginBottom: 22 }}>SNAKE / {activeMode}</div>
          <h1 className="lb-title" style={{ fontSize: 'clamp(40px, 9vw, 72px)', lineHeight: 0.9, letterSpacing: '-0.02em' }}>
            {title}
          </h1>
          <div
            style={{
              width: 48,
              height: 1,
              background: 'var(--snk-line)',
              margin: '22px auto 0',
            }}
          />
          <p
            className="lb-lead"
            style={{ whiteSpace: 'pre-line', margin: '18px auto 0', maxWidth: '44ch', color: 'var(--snk-ink-2)' }}
          >
            {message}
          </p>

          {mediaUrl && (
            <div
              style={{
                position: 'relative',
                maxWidth: 640,
                margin: '30px auto 0',
                border: '1px solid var(--snk-line)',
                background: 'transparent',
                overflow: 'hidden',
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={mediaUrl}
                alt=""
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  background: 'transparent',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  padding: '24px',
                  pointerEvents: 'none',
                }}
              >
                <span
                  style={{
                    fontFamily: 'var(--snk-display)',
                    fontSize: 'clamp(28px, 6vw, 52px)',
                    lineHeight: 0.9,
                    color: 'var(--snk-ink)',
                    textShadow: '0 2px 12px rgba(247,244,238,0.85)',
                    mixBlendMode: 'multiply',
                  }}
                >
                  {title}
                </span>
              </div>
            </div>
          )}

          {activeMode === 'PASSWORD_PROTECTED' ? (
            <div style={{ marginTop: 26 }}>
              <StoreAccessForm />
            </div>
          ) : null}

          <div
            style={{
              marginTop: 30,
              paddingTop: 16,
              borderTop: '1px solid var(--snk-line)',
              fontFamily: 'var(--snk-mono)',
              fontSize: 10,
              letterSpacing: '0.18em',
              color: 'var(--snk-muted)',
              textTransform: 'uppercase',
            }}
          >
            SNAKE — TEMPORARILY OFFLINE
          </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
