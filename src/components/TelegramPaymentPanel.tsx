import CopyButton from '@/components/CopyButton';
import type { InstapayConfig } from '@/lib/instapay';

export function TelegramPaymentPanel({
  orderNumber,
  total,
  instapay,
  deepLink,
  linkState,
  botUsername,
}: {
  orderNumber: string;
  total: number;
  instapay: InstapayConfig | null;
  deepLink: string | null;
  linkState: string | null;
  botUsername: string;
}) {
  return (
    <section className="st-pay-instapay">
      <div className="st-pay-instapay__kicker">PAYMENT / INSTAPAY + TELEGRAM</div>
      <div className="st-pay-instapay__amount">{total} EGP</div>

      <div className="st-pay-steps">
        <div className="st-pay-step">
          <div className="st-pay-step__num">1</div>
          <div className="st-pay-step__body">
            <div className="st-pay-step__title">حوّل المبلغ عبر إنستاباي</div>
            {instapay?.kind === 'link' ? (
              <a className="st-btn st-btn--block" href={instapay.url} target="_blank" rel="noreferrer">افتح إنستاباي</a>
            ) : instapay?.kind === 'handle' ? (
              <>
                <div className="st-pay-handle">
                  <code dir="ltr">{instapay.handle}</code>
                  <CopyButton value={instapay.handle} label="نسخ العنوان" />
                </div>
                <div className="st-pay-note">حوّل المبلغ {total} EGP بالضبط على العنوان أعلاه.</div>
              </>
            ) : (
              <div className="st-pay-note">إنستاباي غير مهيأ حاليًا.</div>
            )}
          </div>
        </div>

        {deepLink ? (
          <div className="st-pay-step">
            <div className="st-pay-step__num">2</div>
            <div className="st-pay-step__body">
              <div className="st-pay-step__title">ابعت سكرين التحويل على تيليجرام</div>
              <a className="st-btn st-btn--block" href={deepLink} target="_blank" rel="noreferrer">
                افتح تيليجرام (@{botUsername}) وابعت سكرين التحويل
              </a>
              {linkState && linkState !== 'PENDING' ? (
                <div className="st-pay-note">تم ربط المحادثة ✅ ابعت سكرين التحويل هناك وهيتم التحقق تلقائيًا.</div>
              ) : (
                <div className="st-pay-note">اضغط الزر، ابعت /start، وبعدها ابعت صورة سكرين التحويل.</div>
              )}
            </div>
          </div>
        ) : null}
      </div>
      <div className="st-pay-note">رقم الأوردر: {orderNumber}</div>
    </section>
  );
}