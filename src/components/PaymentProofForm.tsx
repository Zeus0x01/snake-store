'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function PaymentProofForm({
  orderId,
  token,
  amount,
}: {
  orderId: string;
  token: string;
  amount: number;
}) {
  const router = useRouter();
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError('');
    if (reference.trim().length < 3) {
      setError('يرجى إدخال رقم/مرجع عملية التحويل (3 أحرف على الأقل).');
      return;
    }
    if (file) {
      const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      if (!allowed.includes(file.type)) {
        setError('صيغة صورة الإثبات غير مدعومة (JPG / PNG / WEBP / GIF فقط).');
        return;
      }
      if (file.size > 3 * 1024 * 1024) {
        setError('حجم صورة الإثبات أكبر من 3MB — يرجى ضغطها أولًا.');
        return;
      }
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('token', token);
      fd.set('reference', reference.trim());
      fd.set('note', note.trim());
      if (file) fd.set('proof', file);
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/payment`, {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'تعذّر إرسال بيانات الدفع — حاول مرة أخرى.');
        setBusy(false);
        return;
      }
      setDone(true);
      setBusy(false);
      router.refresh();
    } catch {
      setError('تعذّر الاتصال بالخادم — يرجى المحاولة مرة أخرى.');
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="st-note" style={{ marginTop: 14, color: 'var(--bone, #fff)' }}>
        تم استلام بيانات التحويل بنجاح — سنراجعها ونؤكد الطلب قريبًا. يمكنك تحديث الصفحة لمتابعة الحالة.
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate style={{ marginTop: 18, borderTop: '1px solid var(--line, rgba(255,255,255,.15))', paddingTop: 16 }}>
      <div className="st-kicker" style={{ marginBottom: 10 }}>
        SUBMIT PAYMENT PROOF / إرسال إثبات التحويل
      </div>
      <div className="st-field st-field--full">
        <label className="st-label" htmlFor="pp-ref">
          مرجع عملية التحويل في InstaPay *
        </label>
        <input
          id="pp-ref"
          className="st-input"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="مثال: 123456789"
          required
        />
      </div>
      <div className="st-field st-field--full">
        <label className="st-label" htmlFor="pp-file">
          صورة إثبات التحويل (اختياري — يُفضّل لقطة شاشة واضحة)
        </label>
        <input
          id="pp-file"
          className="st-input"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
          style={{ paddingTop: 10 }}
        />
        <small style={{ color: 'var(--steel, #9a9a9a)' }}>
          الحد الأقصى 3MB · JPG / PNG / WEBP / GIF. المبلغ المطلوب: {amount} EGP.
        </small>
      </div>
      <div className="st-field st-field--full">
        <label className="st-label" htmlFor="pp-note">
          ملاحظة إضافية (اختياري)
        </label>
        <input
          id="pp-note"
          className="st-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="أي تفاصيل تساعدنا في مراجعة التحويل"
        />
      </div>
      {error && <div className="st-error">{error}</div>}
      <button className="st-btn st-btn--block" type="submit" disabled={busy} style={{ marginTop: 8 }}>
        {busy ? 'جاري إرسال بيانات الدفع…' : 'إرسال بيانات الدفع للمراجعة'}
      </button>
      <p className="st-note">
        إرسال بيانات التحويل لا يؤكد الطلب تلقائيًا؛ يبقى الطلب بانتظار مراجعة الإدارة وتأكيد الدفع.
      </p>
    </form>
  );
}
