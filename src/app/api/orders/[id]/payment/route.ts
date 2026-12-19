import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { createNotification } from '@/server/notifications';

export const dynamic = 'force-dynamic';

const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 3 * 1024 * 1024;

function tokenMatches(expected: string | null, provided: string) {
  if (!expected) return true;
  if (!provided) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const contentType = request.headers.get('content-type') || '';

    let token = '';
    let reference = '';
    let note = '';
    let file: File | null = null;

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      token = String(form.get('token') || '');
      reference = String(form.get('reference') || '').trim();
      note = String(form.get('note') || '').trim();
      const f = form.get('proof');
      if (f && typeof f !== 'string') file = f;
    } else {
      const raw = await request.json().catch(() => null);
      const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      token = String(body.token || '');
      reference = String(body.reference || '').trim();
      note = String(body.note || '').trim();
    }

    const order = await prisma.order.findUnique({ where: { id } });
    if (!order || !tokenMatches(order.accessToken, token)) {
      return NextResponse.json({ ok: false, error: 'الطلب غير موجود أو انتهت صلاحية الرابط' }, { status: 404 });
    }
    if (order.paymentMethod !== 'INSTAPAY') {
      return NextResponse.json({ ok: false, error: 'هذا الطلب لا يتطلب إثبات تحويل InstaPay' }, { status: 400 });
    }
    if (order.status === 'CANCELLED') {
      return NextResponse.json({ ok: false, error: 'هذا الطلب ملغي' }, { status: 400 });
    }
    if (order.paymentStatus === 'PAID') {
      return NextResponse.json({ ok: false, error: 'تم تأكيد دفع هذا الطلب بالفعل' }, { status: 400 });
    }
    if (reference.length < 3 || reference.length > 80) {
      return NextResponse.json({ ok: false, error: 'يرجى إدخال رقم/مرجع عملية التحويل (3–80 حرفًا)' }, { status: 400 });
    }
    if (note.length > 500) {
      return NextResponse.json({ ok: false, error: 'الملاحظات طويلة جدًا' }, { status: 400 });
    }

    let proofMediaId: string | null = null;
    if (file) {
      if (!ALLOWED.includes(file.type)) {
        return NextResponse.json({ ok: false, error: 'صيغة الصورة غير مدعومة (JPG / PNG / WEBP / GIF فقط)' }, { status: 400 });
      }
      if (file.size > MAX_BYTES) {
        return NextResponse.json({ ok: false, error: 'حجم صورة الإثبات أكبر من 3MB — يرجى ضغطها أولًا' }, { status: 400 });
      }
      const buffer = Buffer.from(await file.arrayBuffer());
      const dataUrl = `data:${file.type};base64,${buffer.toString('base64')}`;
      const asset = await prisma.mediaAsset.create({
        data: {
          url: dataUrl,
          filename: String(file.name || 'instapay-proof').slice(0, 200),
          mimeType: file.type,
          sizeBytes: file.size,
          folder: 'payment-proofs',
          alt: `إثبات دفع ${order.number}`,
        },
      });
      proofMediaId = asset.id;
    }

    const result = await prisma.$transaction(async (tx) => {
      const submission = await tx.paymentSubmission.create({
        data: {
          orderId: order.id,
          method: 'INSTAPAY',
          reference: reference.slice(0, 80),
          proofMediaId,
          amount: order.total,
          status: 'PAYMENT_SUBMITTED',
          note: note || null,
        },
      });
      const nextPayment = 'PAYMENT_SUBMITTED';
      if (order.paymentStatus !== nextPayment) {
        await tx.order.update({ where: { id: order.id }, data: { paymentStatus: nextPayment } });
      }
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          type: 'PAYMENT_PROOF_SUBMITTED',
          previousValue: order.paymentStatus,
          newValue: nextPayment,
          note: `مرجع التحويل: ${reference.slice(0, 80)}${proofMediaId ? ' — مع صورة إثبات' : ''}`,
          visibility: 'CUSTOMER',
          actorType: 'CUSTOMER',
        },
      });
      return submission;
    });

    await createNotification({
      type: 'PAYMENT_SUBMITTED',
      category: 'payments',
      title: `إثبات دفع جديد — ${order.number}`,
      body: `أرسل العميل ${order.customerName} بيانات تحويل InstaPay بمبلغ ${order.total} EGP — مرجع: ${reference.slice(0, 60)}`,
      relatedOrderId: order.id,
      dedupeKey: `payment-submitted:${result.id}`,
      data: { submissionId: result.id, reference: reference.slice(0, 80) },
    });

    return NextResponse.json({ ok: true, submissionId: result.id, paymentStatus: 'PAYMENT_SUBMITTED' });
  } catch (e) {
    console.error('payment proof failed', e);
    return NextResponse.json({ ok: false, error: 'تعذّر إرسال بيانات الدفع — يرجى المحاولة مرة أخرى' }, { status: 500 });
  }
}
