'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import {
  adminFetch,
  useAdminToast,
  Modal,
  egp,
  fmtDateTime,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  FULFILLMENT_LABELS,
  PAYMENT_METHOD_LABELS,
  statusBadgeClass,
  paymentBadgeClass,
} from '@/components/admin/AdminUI';

type OrderEvent = {
  id: string;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  previousValue: string | null;
  newValue: string | null;
  note: string | null;
  visibility: string;
  actorType: string;
  createdAt: string;
  admin: { id: string; name: string; role: string } | null;
};
type Submission = {
  id: string;
  method: string;
  reference: string | null;
  proofUrl: string | null;
  amount: number;
  status: string;
  note: string | null;
  submittedAt: string;
  verifiedAt: string | null;
  rejectionReason: string | null;
  source?: string | null;
  autoVerified?: boolean;
  ocrSummary?: {
    decision?: string;
    checks?: { amount?: boolean; recipient?: boolean; date?: boolean };
    reasons?: string[];
    extracted?: { amount?: number | null; date?: string | null; reference?: string | null };
    confidence?: number;
    ocrFailed?: boolean;
    forcedReview?: boolean;
  } | null;
};
type OrderFull = {
  id: string;
  number: string;
  status: string;
  fulfillmentStatus: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentRef: string | null;
  paymentVerifiedAt: string | null;
  subtotal: number;
  shipping: number;
  total: number;
  discountAmount: number;
  shippingDiscount?: number;
  couponCode: string | null;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  notes: string | null;
  shippingProvider: string | null;
  trackingNumber: string | null;
  shippingCost: number | null;
  dispatchDate: string | null;
  estimatedDelivery: string | null;
  deliveryNotes: string | null;
  cancelReason: string | null;
  restockedAt: string | null;
  createdAt: string;
  updatedAt: string;
  customerId: string | null;
  customer: { id: string; name: string } | null;
  items: { id: number; productId: string; name: string; sku: string | null; size: string; color: string; price: number; qty: number; image: string | null }[];
  events: OrderEvent[];
  adminNotes: { id: string; body: string; createdAt: string; admin: { id: string; name: string } | null }[];
  paymentSubmissions: Submission[];
  refunds?: { id: string; amount: string | number; reason: string; restock: boolean; createdAt: string }[];
};

const TRANSITIONS: Record<string, string[]> = {
  AWAITING_PAYMENT: ['PLACED', 'CONFIRMED', 'CANCELLED'],
  PLACED: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PROCESSING: ['READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  READY_FOR_SHIPMENT: ['SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED', 'REFUNDED'],
  RETURNED: ['REFUNDED'],
  CANCELLED: [],
  REFUNDED: [],
};

type RiskInfo = { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH'; factors: string[] };
type ReturnRow = {
  id: string;
  status: string;
  reason: string | null;
  note: string | null;
  refundAmount: string | number;
  createdAt: string;
  completedAt: string | null;
  trackingNumber: string | null;
  items: { id: string; quantity: number; restock: boolean; restockedAt: string | null; orderItem: { id: number; name: string; size: string; price: number } }[];
};
type ExchangeRow = {
  id: string;
  status: string;
  reason: string | null;
  createdAt: string;
  items: { id: string; productId: string; size: string; quantity: number; stockAppliedAt: string | null; product?: { name: string } }[];
};

const RETURN_STATUS_LABELS: Record<string, string> = {
  REQUESTED: 'قيد الطلب',
  APPROVED: 'موافق عليه',
  RECEIVED: 'تم الاستلام',
  COMPLETED: 'مكتمل',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغي',
};

const RETURN_ACTIONS: Record<string, { action: string; label: string }[]> = {
  REQUESTED: [
    { action: 'approve', label: 'موافقة' },
    { action: 'reject', label: 'رفض' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  APPROVED: [
    { action: 'receive', label: 'استلام وإرجاع المخزون' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  RECEIVED: [{ action: 'complete', label: 'إكمال وتسجيل الاسترداد' }],
};

const EXCHANGE_STATUS_LABELS: Record<string, string> = {
  REQUESTED: 'قيد الطلب',
  APPROVED: 'موافق عليه',
  SHIPPED: 'تم الشحن',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغي',
};

const EXCHANGE_ACTIONS: Record<string, { action: string; label: string }[]> = {
  REQUESTED: [
    { action: 'approve', label: 'موافقة' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  APPROVED: [
    { action: 'ship', label: 'تم الشحن' },
    { action: 'cancel', label: 'إلغاء' },
  ],
  SHIPPED: [{ action: 'complete', label: 'إكمال وخصم المخزون' }],
};

const EVENT_LABELS: Record<string, string> = {
  ORDER_CREATED: 'إنشاء الطلب',
  STATUS_CHANGED: 'تغيير حالة الطلب',
  STATUS_OVERRIDE: 'تجاوز مسار الحالة',
  PAYMENT_STATUS_CHANGED: 'تغيير حالة الدفع',
  PAYMENT_VERIFIED: 'توثيق الدفع',
  FULFILLMENT_CHANGED: 'تحديث حالة التجهيز',
  SHIPPING_UPDATED: 'تحديث بيانات الشحن',
  INTERNAL_NOTE: 'ملاحظة داخلية',
  PAYMENT_SUBMITTED: 'إرسال إثبات دفع',
  PAYMENT_REJECTED: 'رفض إثبات دفع',
};

function toDateInput(v: string | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export default function OrderDetailClient({
  initialOrder,
  initialRisk = null,
  initialReturns = [],
  initialExchanges = [],
  shippingProviders = [],
  canEdit,
  canRefund = false,
}: {
  initialOrder: OrderFull;
  initialRisk?: RiskInfo | null;
  initialReturns?: ReturnRow[];
  initialExchanges?: ExchangeRow[];
  shippingProviders?: { id: string; name: string; code: string }[];
  canEdit: boolean;
  canRefund?: boolean;
}) {
  const toast = useAdminToast();
  const router = useRouter();
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [order, setOrder] = useState<OrderFull>(initialOrder);
  const [risk] = useState<RiskInfo | null>(initialRisk);
  const [returns, setReturns] = useState<ReturnRow[]>(initialReturns);
  const [exchanges, setExchanges] = useState<ExchangeRow[]>(initialExchanges);
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [returnNote, setReturnNote] = useState('');
  const [returnQty, setReturnQty] = useState<Record<number, number>>({});
  const [returnRestockChoice, setReturnRestockChoice] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState('');
  const [fulfillmentDraft, setFulfillmentDraft] = useState(initialOrder.fulfillmentStatus);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const shippingCardRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [deliveryMode, setDeliveryMode] = useState<'SNAKE' | 'COMPANY'>(
    initialOrder.shippingProvider ? 'COMPANY' : 'SNAKE',
  );
  const [nextStatus, setNextStatus] = useState('');
  const [statusReason, setStatusReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [manualStatus, setManualStatus] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [paymentRef, setPaymentRef] = useState(order.paymentRef || '');
  const [shipping, setShipping] = useState({
    shippingProvider: order.shippingProvider || '',
    trackingNumber: order.trackingNumber || '',
    shippingCost: order.shippingCost != null ? String(order.shippingCost) : '',
    dispatchDate: toDateInput(order.dispatchDate),
    estimatedDelivery: toDateInput(order.estimatedDelivery),
    deliveryNotes: order.deliveryNotes || '',
  });
  const [note, setNote] = useState('');
  const [showInternalEvents, setShowInternalEvents] = useState(true);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundRestock, setRefundRestock] = useState(false);
  const refundKeyRef = useRef('');

  const refunds = order.refunds || [];
  const totalRefunded = refunds.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const remainingRefundable = Math.max(0, Math.round((order.total - totalRefunded) * 100) / 100);
  const orderPaid = order.paymentStatus === 'PAID' || order.paymentStatus === 'REFUNDED';
  const refundIsFull = refundAmount.trim() !== '' && Math.abs(Number(refundAmount) - remainingRefundable) < 0.005;

  async function submitRefund() {
    if (!canRefund || !orderPaid) return;
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast('أدخل مبلغ استرداد صالحًا', true);
      return;
    }
    if (amount > remainingRefundable) {
      toast(`المبلغ أكبر من المتبقي القابل للاسترداد (${remainingRefundable} EGP)`, true);
      return;
    }
    if (refundReason.trim().length < 2) {
      toast('اكتب سبب الاسترداد', true);
      return;
    }
    if (!window.confirm(`تسجيل استرداد ${amount} EGP لهذا الطلب؟${refundIsFull ? ' سيُعتبر استردادًا كاملًا وتتحول حالة الطلب إلى «مسترد».' : ''}`)) return;
    if (!refundKeyRef.current) {
      refundKeyRef.current = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `refund-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    setBusy('refund');
    const res = await adminFetch<{ error?: string }>(`/api/admin/orders/${order.id}/refund`, {
      method: 'POST',
      json: {
        amount,
        reason: refundReason.trim(),
        restock: refundIsFull && refundRestock && !order.restockedAt,
        idempotencyKey: refundKeyRef.current,
      },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تسجيل الاسترداد', true);
      return;
    }
    refundKeyRef.current = '';
    setRefundReason('');
    setRefundRestock(false);
    await refresh();
    const nextRemaining = Math.max(0, Math.round((order.total - totalRefunded - amount) * 100) / 100);
    setRefundAmount(nextRemaining > 0 ? String(nextRemaining) : '');
    toast('تم تسجيل الاسترداد وتحديث حالة الطلب');
  }

  const refresh = useCallback(async () => {
    const res = await adminFetch<{ order?: OrderFull; returns?: ReturnRow[]; exchanges?: ExchangeRow[] }>(`/api/admin/orders/${order.id}`);
    if (res.ok && res.data.order) {
      setOrder(res.data.order);
      if (Array.isArray(res.data.returns)) setReturns(res.data.returns);
      if (Array.isArray(res.data.exchanges)) setExchanges(res.data.exchanges);
      setFulfillmentDraft(res.data.order.fulfillmentStatus);
      setNextStatus('');
      setStatusReason('');
    }
  }, [order.id]);

  async function patch(body: Record<string, unknown>, successMessage: string, tag = 'action') {
    if (!canEdit) return false;
    setBusy(tag);
    const res = await adminFetch<{ error?: string }>('/api/admin/orders', {
      method: 'PATCH',
      json: { id: order.id, ...body },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذّر تحديث الطلب', true);
      return false;
    }
    await refresh();
    toast(successMessage);
    return true;
  }

  async function changeStatus() {
    if (!nextStatus) {
      toast('اختر الحالة الجديدة أولًا', true);
      return;
    }
    let reason = statusReason.trim();
    if (nextStatus === 'CANCELLED' && !reason) {
      if (!window.confirm('إلغاء الطلب سيرجّع المخزون تلقائيًا. هل تريد المتابعة بدون كتابة سبب؟')) return;
    }
    if (nextStatus === 'RETURNED' && !window.confirm(`تسجيل الطلب كمرتجع${restock ? ' مع إرجاع المخزون' : ' بدون إرجاع المخزون'}؟`)) return;
    const ok = await patch(
      { status: nextStatus, overrideReason: reason || undefined, restock: nextStatus === 'RETURNED' ? restock : undefined },
      `تم تحديث حالة الطلب إلى «${ORDER_STATUS_LABELS[nextStatus]}»`,
      'status',
    );
    if (ok) setNextStatus('');
  }

  async function changeManualStatus() {
    if (!manualStatus) return;
    if (!manualReason.trim()) {
      toast('اكتب سبب تجاوز مسار الحالة (إلزامي للتغييرات غير القياسية)', true);
      return;
    }
    const ok = await patch({ status: manualStatus, overrideReason: manualReason.trim() }, 'تم تطبيق تغيير الحالة مع تسجيل السبب', 'manual');
    if (ok) {
      setManualStatus('');
      setManualReason('');
    }
  }

  async function confirmPayment() {
    if (!window.confirm('تأكيد استلام مبلغ الطلب؟ سيتم توثيق الدفع واحتسابه ضمن الإيرادات المحصلة.')) return;
    await patch({ paymentStatus: 'PAID', paymentRef: paymentRef.trim() || undefined }, 'تم توثيق الدفع بنجاح', 'pay');
  }

  async function rejectPayment() {
    const reason = window.prompt('سبب رفض إثبات الدفع (سيظهر للعميل في حالة الطلب):');
    if (reason === null) return;
    if (!reason.trim()) {
      toast('سبب الرفض مطلوب', true);
      return;
    }
    await patch({ paymentStatus: 'REJECTED', overrideReason: reason.trim() }, 'تم رفض إثبات الدفع', 'pay');
  }

  function chooseDeliveryMode(mode: 'SNAKE' | 'COMPANY') {
    setDeliveryMode(mode);
    if (mode === 'SNAKE') {
      setShipping((prev) => ({ ...prev, shippingProvider: '', trackingNumber: '' }));
    }
  }

  async function saveShipping() {
    const isCompany = deliveryMode === 'COMPANY';
    const provider = isCompany ? shipping.shippingProvider.trim() : '';
    const tracking = isCompany ? shipping.trackingNumber.trim() : '';
    if (isCompany && !provider) {
      toast('اختر شركة الشحن أو اكتب اسمها، أو اختر «توصيل SNAKE»', true);
      return;
    }
    const cost = shipping.shippingCost.trim() === '' ? null : Number(shipping.shippingCost);
    if (cost !== null && (!Number.isFinite(cost) || cost < 0)) {
      toast('تكلفة الشحن غير صالحة', true);
      return;
    }
    await patch(
      {
        shippingProvider: provider,
        trackingNumber: tracking,
        shippingCost: cost,
        dispatchDate: shipping.dispatchDate || '',
        estimatedDelivery: shipping.estimatedDelivery || '',
        deliveryNotes: shipping.deliveryNotes,
      },
      isCompany ? 'تم حفظ بيانات الشحن مع شركة الشحن' : 'تم حفظ بيانات التوصيل — توصيل SNAKE',
      'shipping',
    );
  }

  async function savePaymentRef() {
    await patch({ paymentRef: paymentRef.trim() }, 'تم حفظ مرجع الدفع', 'payref');
  }

  async function addNote() {
    if (!note.trim()) {
      toast('اكتب الملاحظة أولًا', true);
      return;
    }
    const ok = await patch({ internalNote: note.trim() }, 'تمت إضافة الملاحظة', 'note');
    if (ok) setNote('');
  }

  async function quickStatus(status: string, body: Record<string, unknown> = {}, msg?: string) {
    await patch({ status, ...body }, msg || `تم نقل الطلب إلى «${ORDER_STATUS_LABELS[status]}»`, `q-${status}`);
  }

  async function submitReturn() {
    if (!canEdit) return;
    if (returnReason.trim().length < 2) {
      toast('اكتب سبب المرتجع', true);
      return;
    }
    const items = order.items
      .map((it) => ({
        orderItemId: it.id,
        quantity: Math.floor(Number(returnQty[it.id] || 0)),
        restock: Boolean(returnRestockChoice[it.id]),
      }))
      .filter((it) => it.quantity > 0);
    if (!items.length) {
      toast('حدد كمية قطعة واحدة على الأقل', true);
      return;
    }
    setBusy('return');
    const res = await adminFetch<{ error?: string }>('/api/admin/returns', {
      method: 'POST',
      json: { orderId: order.id, reason: returnReason.trim(), note: returnNote.trim() || null, items },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر تسجيل المرتجع', true);
      return;
    }
    setReturnOpen(false);
    setReturnReason('');
    setReturnNote('');
    setReturnQty({});
    setReturnRestockChoice({});
    await refresh();
    toast('تم تسجيل المرتجع');
  }

  async function returnAction(id: string, action: string) {
    if (!canEdit) return;
    if (action === 'complete' && !window.confirm('إكمال المرتجع سيسجل استردادًا ماليًا بمجموع قيمة القطع المرتجعة. متابعة؟')) return;
    setBusy(`ret-${id}-${action}`);
    const res = await adminFetch<{ error?: string; return?: ReturnRow }>('/api/admin/returns', {
      method: 'PATCH',
      json: { id, action },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر تحديث المرتجع', true);
      return;
    }
    await refresh();
    toast('تم تحديث المرتجع');
  }

  async function exchangeAction(id: string, action: string) {
    if (!canEdit) return;
    if (action === 'complete' && !window.confirm('إكمال الاستبدال سيخصم القطع البديلة من المخزون. متابعة؟')) return;
    setBusy(`exc-${id}-${action}`);
    const res = await adminFetch<{ error?: string }>('/api/admin/exchanges', {
      method: 'PATCH',
      json: { id, action },
    });
    setBusy('');
    if (!res.ok) {
      toast(res.data.error || 'تعذر تحديث الاستبدال', true);
      return;
    }
    await refresh();
    toast('تم تحديث الاستبدال');
  }

  function openCancel() {
    setCancelReason('');
    setCancelOpen(true);
  }

  async function submitCancel() {
    if (!canEdit) return;
    if (cancelReason.trim().length < 2) {
      toast('اكتب سبب الإلغاء أولًا', true);
      return;
    }
    const ok = await patch(
      { status: 'CANCELLED', overrideReason: cancelReason.trim() },
      'تم إلغاء الطلب وإرجاع المخزون',
      'q-CANCELLED',
    );
    if (ok) {
      setCancelOpen(false);
      setCancelReason('');
    }
  }

  async function saveFulfillment() {
    if (!canEdit || !fulfillmentDraft) return;
    const mapped: Record<string, string> = {
      PROCESSING: 'PROCESSING',
      READY: 'READY_FOR_SHIPMENT',
      SHIPPED: 'SHIPPED',
      OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
      DELIVERED: 'DELIVERED',
    };
    const targetStatus = mapped[fulfillmentDraft];
    const includeStatus = Boolean(
      targetStatus &&
        targetStatus !== order.status &&
        (TRANSITIONS[order.status] || []).includes(targetStatus),
    );
    const payload: Record<string, unknown> = { fulfillmentStatus: fulfillmentDraft };
    if (includeStatus) payload.status = targetStatus;
    await patch(
      payload,
      includeStatus
        ? `تم تحديث التجهيز والطلب إلى «${ORDER_STATUS_LABELS[targetStatus]}»`
        : 'تم تحديث حالة التجهيز',
      'fulfillment',
    );
  }

  async function startPaymentReview() {
    await patch({ paymentStatus: 'UNDER_VERIFICATION' }, 'تم تحويل الطلب إلى قيد مراجعة الدفع', 'payReview');
  }

  async function deleteThisOrder() {
    if (!canEdit || deleteBusy) return;
    const ok = window.confirm(`حذف الطلب ${order.number} نهائيًا؟\nسيتم حذف العناصر والمدفوعات والمرتجعات وسجل الطلب. لا يمكن التراجع.`);
    if (!ok) return;
    const restock = window.confirm('هل تريد إرجاع كميات هذا الطلب إلى المخزون قبل الحذف؟\nموافق = إرجاع المخزون · إلغاء = حذف بدون تعديل المخزون.');
    setDeleteBusy(true);
    const res = await adminFetch<{ error?: string; restocked?: boolean }>(`/api/admin/orders/${order.id}`, {
      method: 'DELETE',
      json: { restock },
    });
    setDeleteBusy(false);
    if (!res.ok) {
      toast(res.data.error || 'تعذّر حذف الطلب', true);
      return;
    }
    toast(res.data.restocked ? 'تم حذف الطلب وإرجاع المخزون' : 'تم حذف الطلب نهائيًا');
    router.push('/admin/orders');
    router.refresh();
  }

  const transitions = TRANSITIONS[order.status] || [];
  const canConfirm = canEdit && transitions.includes('CONFIRMED');
  const canCancel = canEdit && transitions.includes('CANCELLED');
  const canShip = canEdit && transitions.includes('SHIPPED');
  const canOutForDelivery = canEdit && transitions.includes('OUT_FOR_DELIVERY');
  const canDeliver = canEdit && transitions.includes('DELIVERED');
  const manualDeliverySteps = ['PROCESSING', 'READY_FOR_SHIPMENT', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
  const availableManualSteps = transitions.filter((s) => (manualDeliverySteps as readonly string[]).includes(s));
  const customerHref = order.customerId ? `/admin/customers/${order.customerId}` : null;
  const waPhone = order.phone.replace(/\D/g, '').replace(/^0/, '20');
  const visibleEvents = order.events.filter((e) => showInternalEvents || e.visibility !== 'INTERNAL');

  return (
    <div className="ad-order-detail" data-order-detail data-order-number={order.number} data-order-status={order.status} data-fulfillment-status={order.fulfillmentStatus} data-payment-status={order.paymentStatus}>
      <div className="ad-page-head">
        <div>
          <div className="ad-row" style={{ marginBottom: 6 }}>
            <Link href="/admin/orders" className="ad-btn ad-btn--sm">→ الطلبات</Link>
            <span className="ad-code" style={{ fontSize: 13 }}>{order.number}</span>
          </div>
          <h1>طلب {order.number}</h1>
          <p>أُنشئ في {fmtDateTime(order.createdAt)} · آخر تحديث {fmtDateTime(order.updatedAt)}</p>
        </div>
        <div className="ad-actions">
          <span className={`ad-badge ${statusBadgeClass(order.status)}`}>{ORDER_STATUS_LABELS[order.status] || order.status}</span>
          <span className={`ad-badge ${paymentBadgeClass(order.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}</span>
          <a className="ad-btn ad-btn--sm" data-action="print-label" href={`/api/admin/orders/${order.id}/label`} target="_blank" rel="noreferrer">بوليصة الشحن ↗</a>
          {canEdit && (
            <button type="button" className="ad-btn ad-btn--sm" data-action="open-return" onClick={() => setReturnOpen(true)}>+ مرتجع</button>
          )}
          <button type="button" className="ad-btn" onClick={() => window.print()}>طباعة</button>
          {canEdit && (
            <button
              type="button"
              className="ad-btn ad-btn--red ad-btn--sm"
              data-action="delete-order"
              disabled={deleteBusy}
              onClick={() => void deleteThisOrder()}
            >
              {deleteBusy ? 'جاري الحذف…' : 'حذف الطلب'}
            </button>
          )}
        </div>
      </div>

      <div className="ad-split">
        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>القطع المطلوبة</h2>
                <p>{order.items.reduce((s, i) => s + i.qty, 0)} قطعة</p>
              </div>
            </div>
            <div className="ad-card-body">
              <div className="ad-order-items">
                {order.items.map((it) => (
                  <div className="ad-order-item" key={it.id}>
                    {it.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img className="ad-thumb" src={it.image} alt={it.name} />
                    ) : (
                      <div className="ad-thumb" />
                    )}
                    <div className="ad-order-item-info">
                      <b>{it.name}</b>
                      <span>
                        مقاس {it.size}
                        {it.color ? ` · لون ${it.color}` : ''}
                        {it.sku ? ` · SKU ${it.sku}` : ''}
                        {' '}· {it.qty} × {egp(it.price)}
                      </span>
                      <div style={{ marginTop: 4 }}>
                        <Link href={`/admin/products?q=${encodeURIComponent(it.productId)}`} className="ad-small" style={{ textDecoration: 'underline' }}>
                          عرض المنتج
                        </Link>
                      </div>
                    </div>
                    <b className="ad-num">{egp(it.price * it.qty)}</b>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14 }}>
                <dl className="ad-kv">
                  <dt>المجموع الفرعي</dt>
                  <dd className="ad-num">{egp(order.subtotal)}</dd>
                  {order.discountAmount > 0 && (
                    <>
                      <dt>الخصم {order.couponCode ? `(${order.couponCode})` : ''}</dt>
                      <dd className="ad-num" style={{ color: 'var(--ad-green)' }}>− {egp(order.discountAmount)}</dd>
                    </>
                  )}
                  <dt>الشحن</dt>
                  <dd className="ad-num">{egp(order.shipping)}</dd>
                  {(order.shippingDiscount ?? 0) > 0 && (
                    <>
                      <dt>خصم الشحن</dt>
                      <dd className="ad-num" style={{ color: 'var(--ad-green)' }}>− {egp(order.shippingDiscount ?? 0)}</dd>
                    </>
                  )}
                  <dt style={{ fontSize: 13.5, color: 'var(--ad-ink)', fontWeight: 700 }}>الإجمالي</dt>
                  <dd className="ad-num" style={{ fontSize: 17, fontWeight: 800 }}>{egp(order.total)}</dd>
                </dl>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الحالة والتجهيز</h2>
                  <p>الحالة الحالية: {ORDER_STATUS_LABELS[order.status]} · التجهيز: {FULFILLMENT_LABELS[order.fulfillmentStatus] || order.fulfillmentStatus}</p>
                </div>
              </div>
              <div className="ad-card-body ad-stack">
                <div className="ad-row ad-fulfillment-row">
                  <label className="ad-field" style={{ minWidth: 170 }}>
                    <span>تحديث حالة التجهيز</span>
                    <select
                      className="ad-select"
                      data-fulfillment-select
                      value={fulfillmentDraft}
                      onChange={(e) => setFulfillmentDraft(e.target.value)}
                      aria-label="حالة التجهيز"
                    >
                      {Object.entries(FULFILLMENT_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ad-btn"
                    data-action="save-fulfillment"
                    disabled={Boolean(busy) || fulfillmentDraft === order.fulfillmentStatus}
                    onClick={() => void saveFulfillment()}
                  >
                    {busy === 'fulfillment' ? 'جاري التحديث…' : 'تحديث التجهيز'}
                  </button>
                </div>

                {(canConfirm || canCancel) && (
                  <div className="ad-row ad-quick-order-row">
                    {canConfirm && (
                      <button
                        type="button"
                        className="ad-btn ad-btn--green"
                        data-action="confirm-order"
                        disabled={Boolean(busy)}
                        onClick={() => void quickStatus('CONFIRMED', {}, 'تم تأكيد الطلب')}
                      >
                        {busy === 'q-CONFIRMED' ? 'جاري التأكيد…' : '✓ تأكيد الطلب'}
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        className="ad-btn ad-btn--red"
                        data-action="cancel-order"
                        disabled={Boolean(busy)}
                        onClick={openCancel}
                      >
                        ✕ إلغاء الطلب
                      </button>
                    )}
                  </div>
                )}

                {transitions.length > 0 ? (
                  <div className="ad-row">
                    <select className="ad-select" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)} aria-label="الحالة التالية">
                      <option value="">اختر الحالة التالية…</option>
                      {transitions.map((s) => (
                        <option key={s} value={s}>{ORDER_STATUS_LABELS[s] || s}</option>
                      ))}
                    </select>
                    <input
                      className="ad-input ad-input--grow"
                      placeholder="سبب / ملاحظة (اختياري، إلزامي عند التجاوز أو الإلغاء)"
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                    />
                    {nextStatus === 'RETURNED' && (
                      <label className="ad-check">
                        <input type="checkbox" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
                        إرجاع المخزون
                      </label>
                    )}
                    <button type="button" className="ad-btn ad-btn--dark" disabled={!nextStatus || Boolean(busy)} onClick={changeStatus}>
                      {busy === 'status' ? 'جاري التحديث…' : 'تحديث الحالة'}
                    </button>
                  </div>
                ) : (
                  <div className="ad-alert ad-alert--info">هذه الحالة نهائية ولا توجد انتقالات قياسية تالية.</div>
                )}

                {['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT'].includes(order.status) && (
                  <div className="ad-row">
                    <span className="ad-small ad-muted">إجراءات سريعة:</span>
                    {order.status === 'CONFIRMED' && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('PROCESSING')}>قيد التجهيز</button>
                    )}
                    {['CONFIRMED', 'PROCESSING'].includes(order.status) && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('READY_FOR_SHIPMENT')}>جاهز للشحن</button>
                    )}
                    {['CONFIRMED', 'PROCESSING', 'READY_FOR_SHIPMENT'].includes(order.status) && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('SHIPPED', {}, 'تم تعليم الطلب كمشحون')}>تم الشحن</button>
                    )}
                    {order.status === 'SHIPPED' && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('OUT_FOR_DELIVERY', {}, 'الطلب الآن خارج للتوصيل')}>خارج للتوصيل</button>
                    )}
                    {canDeliver && (
                      <button type="button" className="ad-btn ad-btn--sm" disabled={Boolean(busy)} onClick={() => quickStatus('DELIVERED', {}, 'تم تسليم الطلب للعميل')}>تم التوصيل</button>
                    )}
                  </div>
                )}

                {order.restockedAt && (
                  <div className="ad-alert ad-alert--ok">تم إرجاع مخزون هذا الطلب في {fmtDateTime(order.restockedAt)}.</div>
                )}
                {order.cancelReason && <div className="ad-alert ad-alert--err">سبب الإلغاء / الرفض: {order.cancelReason}</div>}

                <details>
                  <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--ad-muted)' }}>تجاوز مسار الحالة (يتطلب سببًا وسيُسجَّل في سجل النشاط)</summary>
                  <div className="ad-row" style={{ marginTop: 10 }}>
                    <select className="ad-select" value={manualStatus} onChange={(e) => setManualStatus(e.target.value)}>
                      <option value="">أي حالة…</option>
                      {Object.entries(ORDER_STATUS_LABELS)
                        .filter(([k]) => k !== order.status)
                        .map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                    </select>
                    <input
                      className="ad-input ad-input--grow"
                      placeholder="سبب التجاوز (إلزامي)"
                      value={manualReason}
                      onChange={(e) => setManualReason(e.target.value)}
                    />
                    <button type="button" className="ad-btn ad-btn--red" disabled={!manualStatus || !manualReason.trim() || Boolean(busy)} onClick={changeManualStatus}>
                      تطبيق التجاوز
                    </button>
                  </div>
                </details>
              </div>
            </div>
          )}

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الدفع</h2>
                  <p>{PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod} · {PAYMENT_STATUS_LABELS[order.paymentStatus]}</p>
                </div>
                <span className={`ad-badge ${paymentBadgeClass(order.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[order.paymentStatus]}</span>
              </div>
              <div className="ad-card-body ad-stack">
                <div className="ad-row">
                  <label className="ad-field ad-input--grow">
                    <span>مرجع / رقم عملية التحويل</span>
                    <input className="ad-input ad-input-ltr" value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder="InstaPay reference" />
                  </label>
                  <button type="button" className="ad-btn" disabled={Boolean(busy)} onClick={savePaymentRef}>حفظ المرجع</button>
                </div>
                {order.paymentVerifiedAt && (
                  <div className="ad-small ad-muted">تم توثيق الدفع في {fmtDateTime(order.paymentVerifiedAt)}</div>
                )}
                {order.paymentStatus !== 'PAID' && order.paymentStatus !== 'REFUNDED' && (
                  <div className="ad-row">
                    {order.paymentStatus !== 'UNDER_VERIFICATION' && (
                      <button
                        type="button"
                        className="ad-btn ad-btn--dark"
                        data-action="start-payment-review"
                        disabled={Boolean(busy)}
                        onClick={() => void startPaymentReview()}
                      >
                        {busy === 'payReview' ? 'جاري التحويل…' : 'بدء مراجعة الدفع'}
                      </button>
                    )}
                    <button type="button" className="ad-btn ad-btn--green" data-action="confirm-payment" disabled={Boolean(busy)} onClick={confirmPayment}>
                      {busy === 'pay' ? 'جاري التوثيق…' : '✓ تأكيد استلام الدفع'}
                    </button>
                    <button type="button" className="ad-btn ad-btn--red" data-action="reject-payment" disabled={Boolean(busy)} onClick={rejectPayment}>
                      ✕ رفض إثبات الدفع
                    </button>
                  </div>
                )}
                {order.paymentSubmissions.length > 0 && (
                  <div className="ad-stack">
                    <b style={{ fontSize: 12.5 }}>إثباتات الدفع المرسلة ({order.paymentSubmissions.length})</b>
                    {order.paymentSubmissions.map((s) => (
                      <div key={s.id} className="ad-alert ad-alert--info" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                        {s.proofUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <a href={s.proofUrl} target="_blank" rel="noreferrer">
                            <img src={s.proofUrl} alt="إثبات الدفع" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--ad-line)' }} />
                          </a>
                        )}
                        <div style={{ flex: 1, minWidth: 160, fontSize: 12 }}>
                          <b>مرجع: {s.reference || '—'}</b>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                            <span className="ad-badge ad-badge--muted">{s.source === 'TELEGRAM' ? 'تيليجرام' : 'الموقع'}</span>
                            {s.autoVerified && <span className="ad-badge ad-badge--green">تحقق تلقائي ✅</span>}
                          </div>
                          <div>المبلغ: {egp(s.amount)} · الحالة: {s.status}</div>
                          {s.ocrSummary && (
                            <div style={{ fontSize: 11.5, color: 'var(--ad-muted)', marginTop: 2 }}>
                              المبلغ {s.ocrSummary.checks?.amount ? '✓' : '✗'} · المستلم {s.ocrSummary.checks?.recipient ? '✓' : '✗'} · التاريخ {s.ocrSummary.checks?.date ? '✓' : '✗'}
                              {s.ocrSummary.extracted?.amount != null && ` · ${s.ocrSummary.extracted.amount} EGP`}
                              {s.ocrSummary.extracted?.date && ` · ${s.ocrSummary.extracted.date}`}
                              {s.ocrSummary.extracted?.reference && ` · ${s.ocrSummary.extracted.reference}`}
                              {s.ocrSummary.ocrFailed && ' · تعذر قراءة الصورة'}
                              {s.ocrSummary.forcedReview && ' · مراجعة إلزامية (رفض سابق)'}
                              {Array.isArray(s.ocrSummary.reasons) && s.ocrSummary.reasons.length > 0 && (
                                <div>{s.ocrSummary.reasons.map((r) => ({
                                  AMOUNT_MISSING: 'المبلغ غير مقروء',
                                  AMOUNT_MISMATCH: 'المبلغ غير مطابق',
                                  RECIPIENT_UNVERIFIED: 'المستلم غير مطابق',
                                  DATE_MISSING: 'التاريخ غير مقروء',
                                  DATE_OUT_OF_RANGE: 'التاريخ خارج النطاق',
                                }[r] || r)).join(' · ')}</div>
                              )}
                            </div>
                          )}
                          <div>أُرسل: {fmtDateTime(s.submittedAt)}{s.verifiedAt ? ` · تمت المراجعة: ${fmtDateTime(s.verifiedAt)}` : ''}</div>
                          {s.note && <div>ملاحظة العميل: {s.note}</div>}
                          {s.rejectionReason && <div style={{ color: 'var(--ad-red)' }}>سبب الرفض: {s.rejectionReason}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {(canRefund || refunds.length > 0) && (
            <div className="ad-card">
              <div className="ad-card-head">
                <div>
                  <h2>الاسترداد المالي</h2>
                  <p>الاسترداد الكامل يحوّل حالة الطلب إلى «مسترد» ويُسجّل في سجل النشاط. إرجاع المخزون اختياري ويُطبق للاسترداد الكامل فقط.</p>
                </div>
                {refunds.length > 0 && (
                  <span className="ad-badge ad-badge--muted">مسترد: {egp(totalRefunded)} · متبقٍ: {egp(remainingRefundable)}</span>
                )}
              </div>
              <div className="ad-card-body ad-stack">
                {refunds.length > 0 && (
                  <div className="ad-stack">
                    {refunds.map((r) => (
                      <div key={r.id} className="ad-alert ad-alert--info" style={{ fontSize: 12 }}>
                        <b>{egp(Number(r.amount))}</b> · {fmtDateTime(r.createdAt)}
                        {r.restock ? ' · أُعيد المخزون' : ' · بدون إرجاع مخزون'}
                        <div>السبب: {r.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
                {canRefund && orderPaid && remainingRefundable > 0 && (
                  <div className="ad-stack">
                    <div className="ad-row">
                      <label className="ad-field">
                        <span>مبلغ الاسترداد (EGP)</span>
                        <input
                          className="ad-input ad-input-ltr"
                          type="number"
                          min={0}
                          max={remainingRefundable}
                          step="0.01"
                          value={refundAmount}
                          onChange={(e) => { setRefundAmount(e.target.value); refundKeyRef.current = ''; }}
                          placeholder={`حتى ${remainingRefundable}`}
                        />
                      </label>
                      <label className="ad-field ad-input--grow">
                        <span>سبب الاسترداد (إلزامي)</span>
                        <input
                          className="ad-input"
                          value={refundReason}
                          onChange={(e) => { setRefundReason(e.target.value); refundKeyRef.current = ''; }}
                          placeholder="مثال: الطلب مرتجع / عيب في القطعة"
                        />
                      </label>
                    </div>
                    <label className="ad-check" style={{ opacity: refundIsFull && !order.restockedAt ? 1 : 0.6 }}>
                      <input
                        type="checkbox"
                        checked={refundIsFull && !order.restockedAt && refundRestock}
                        disabled={!refundIsFull || Boolean(order.restockedAt)}
                        onChange={(e) => { setRefundRestock(e.target.checked); refundKeyRef.current = ''; }}
                      />
                      إرجاع المخزون {order.restockedAt ? '(تم إرجاع مخزون هذا الطلب مسبقًا)' : '(متاح فقط عند استرداد كامل المبلغ المتبقي)'}
                    </label>
                    <div className="ad-row">
                      <button type="button" className="ad-btn ad-btn--red" disabled={Boolean(busy)} onClick={() => void submitRefund()}>
                        {busy === 'refund' ? 'جاري تسجيل الاسترداد…' : 'تسجيل الاسترداد'}
                      </button>
                    </div>
                  </div>
                )}
                {canRefund && remainingRefundable <= 0 && (
                  <div className="ad-alert ad-alert--ok">تم استرداد كامل قيمة الطلب.</div>
                )}
                {canRefund && remainingRefundable > 0 && !orderPaid && (
                  <p className="ad-muted" style={{ margin: 0, fontSize: 12 }}>
                    لا يمكن تسجيل استرداد إلا بعد تأكيد تحصيل قيمة الطلب (حالة الدفع «مدفوع»).
                  </p>
                )}
                {!canRefund && (
                  <p className="ad-muted" style={{ margin: 0, fontSize: 12 }}>تسجيل الاسترداد يتطلب صلاحية finance.manage.</p>
                )}
              </div>
            </div>
          )}

          {(returns.length > 0 || exchanges.length > 0) && (
            <div className="ad-card" data-card="returns">
              <div className="ad-card-head">
                <div>
                  <h2>المرتجعات والاستبدالات</h2>
                  <p>{returns.length} مرتجع · {exchanges.length} استبدال</p>
                </div>
              </div>
              <div className="ad-card-body ad-stack">
                {returns.map((r) => (
                  <div key={r.id} className="ad-alert ad-alert--info" style={{ fontSize: 12 }}>
                    <div className="ad-row" style={{ justifyContent: 'space-between' }}>
                      <b>مرتجع · {RETURN_STATUS_LABELS[r.status] || r.status}</b>
                      <span className="ad-muted">{fmtDateTime(r.createdAt)}</span>
                    </div>
                    <div>{r.items.map((it) => `${it.orderItem.name} (${it.orderItem.size}) ×${it.quantity}`).join(' · ')}</div>
                    {r.reason && <div>السبب: {r.reason}</div>}
                    {Number(r.refundAmount) > 0 && <div>الاسترداد: {egp(Number(r.refundAmount))}</div>}
                    {canEdit && RETURN_ACTIONS[r.status] && (
                      <div className="ad-row" style={{ marginTop: 6 }}>
                        {RETURN_ACTIONS[r.status].map((a) => (
                          <button
                            key={a.action}
                            type="button"
                            className={`ad-btn ad-btn--sm${a.action === 'cancel' || a.action === 'reject' ? ' ad-btn--red' : a.action === 'approve' || a.action === 'complete' ? ' ad-btn--green' : ''}`}
                            disabled={Boolean(busy)}
                            onClick={() => void returnAction(r.id, a.action)}
                          >
                            {busy === `ret-${r.id}-${a.action}` ? '…' : a.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {exchanges.map((ex) => (
                  <div key={ex.id} className="ad-alert ad-alert--info" style={{ fontSize: 12 }}>
                    <div className="ad-row" style={{ justifyContent: 'space-between' }}>
                      <b>استبدال · {EXCHANGE_STATUS_LABELS[ex.status] || ex.status}</b>
                      <span className="ad-muted">{fmtDateTime(ex.createdAt)}</span>
                    </div>
                    <div>{ex.items.map((it) => `${it.product?.name || it.productId} (${it.size}) ×${it.quantity}`).join(' · ')}</div>
                    {canEdit && EXCHANGE_ACTIONS[ex.status] && (
                      <div className="ad-row" style={{ marginTop: 6 }}>
                        {EXCHANGE_ACTIONS[ex.status].map((a) => (
                          <button
                            key={a.action}
                            type="button"
                            className={`ad-btn ad-btn--sm${a.action === 'cancel' ? ' ad-btn--red' : a.action === 'complete' ? ' ad-btn--green' : ''}`}
                            disabled={Boolean(busy)}
                            onClick={() => void exchangeAction(ex.id, a.action)}
                          >
                            {busy === `exc-${ex.id}-${a.action}` ? '…' : a.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {canEdit && (
            <div className="ad-card" ref={shippingCardRef} data-card="shipping">
              <div className="ad-card-head">
                <div>
                  <h2>الشحن والتتبع</h2>
                  <p>اختر طريقة التوصيل وحدّث حالة الطلب يدويًا أو أضف شركة شحن — تظهر للعميل في صفحة تتبع الطلب</p>
                </div>
                <span className="ad-badge ad-badge--muted">{deliveryMode === 'COMPANY' ? 'شركة شحن' : 'توصيل SNAKE'}</span>
              </div>
              <div className="ad-card-body ad-stack">
                <div>
                  <span className="ad-small ad-muted">طريقة التوصيل</span>
                  <div className="ad-row" style={{ marginTop: 6 }} role="group" aria-label="طريقة التوصيل">
                    <button
                      type="button"
                      className={`ad-btn ad-btn--sm${deliveryMode === 'SNAKE' ? ' ad-btn--dark' : ''}`}
                      data-delivery-mode="SNAKE"
                      aria-pressed={deliveryMode === 'SNAKE'}
                      onClick={() => chooseDeliveryMode('SNAKE')}
                    >
                      🛵 توصيل SNAKE (بنفسي)
                    </button>
                    <button
                      type="button"
                      className={`ad-btn ad-btn--sm${deliveryMode === 'COMPANY' ? ' ad-btn--dark' : ''}`}
                      data-delivery-mode="COMPANY"
                      aria-pressed={deliveryMode === 'COMPANY'}
                      onClick={() => chooseDeliveryMode('COMPANY')}
                    >
                      🚚 شركة شحن
                    </button>
                  </div>
                </div>

                <div className="ad-form-grid ad-form-grid--3">
                  {deliveryMode === 'COMPANY' && (
                    <>
                      <label className="ad-field">
                        <span>شركة الشحن</span>
                        <input
                          className="ad-input"
                          list="order-shipping-provider-list"
                          data-shipping-field="provider"
                          value={shipping.shippingProvider}
                          onChange={(e) => setShipping({ ...shipping, shippingProvider: e.target.value })}
                          placeholder="اختر شركة أو اكتب اسمها"
                        />
                        <datalist id="order-shipping-provider-list">
                          {shippingProviders.map((p) => (
                            <option key={p.id} value={p.name}>{p.code}</option>
                          ))}
                        </datalist>
                      </label>
                      <label className="ad-field">
                        <span>رقم التتبع</span>
                        <input
                          className="ad-input ad-input-ltr"
                          data-shipping-field="tracking"
                          value={shipping.trackingNumber}
                          onChange={(e) => setShipping({ ...shipping, trackingNumber: e.target.value })}
                          placeholder="Tracking number"
                        />
                      </label>
                    </>
                  )}
                  <label className="ad-field">
                    <span>تكلفة الشحن الفعلية (EGP)</span>
                    <input className="ad-input" type="number" min={0} value={shipping.shippingCost} onChange={(e) => setShipping({ ...shipping, shippingCost: e.target.value })} />
                  </label>
                  <label className="ad-field">
                    <span>تاريخ الإرسال</span>
                    <input className="ad-input ad-input-ltr" type="date" value={shipping.dispatchDate} onChange={(e) => setShipping({ ...shipping, dispatchDate: e.target.value })} />
                  </label>
                  <label className="ad-field">
                    <span>موعد التسليم المتوقع</span>
                    <input className="ad-input ad-input-ltr" type="date" value={shipping.estimatedDelivery} onChange={(e) => setShipping({ ...shipping, estimatedDelivery: e.target.value })} />
                  </label>
                  <label className="ad-field ad-span-2">
                    <span>ملاحظات التسليم</span>
                    <input className="ad-input" value={shipping.deliveryNotes} onChange={(e) => setShipping({ ...shipping, deliveryNotes: e.target.value })} placeholder="ملاحظات تظهر للعميل بخصوص التوصيل" />
                  </label>
                </div>

                {deliveryMode === 'COMPANY' && shippingProviders.length === 0 && (
                  <p className="ad-small ad-muted" style={{ margin: 0 }}>
                    لا توجد شركات شحن مضافة. أضفها من <Link href="/admin/operations">التشغيل والشحن</Link> أو اكتب اسم الشركة يدويًا.
                  </p>
                )}

                <div>
                  <span className="ad-small ad-muted">تحديث حالة الطلب يدويًا (بدون انتظار شركة شحن)</span>
                  <div className="ad-row" style={{ marginTop: 6 }}>
                    {availableManualSteps.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`ad-btn ad-btn--sm${s === 'DELIVERED' ? ' ad-btn--green' : s === 'SHIPPED' || s === 'OUT_FOR_DELIVERY' ? ' ad-btn--dark' : ''}`}
                        data-manual-status={s}
                        disabled={Boolean(busy)}
                        onClick={() => void quickStatus(s, {}, `تم تحديث حالة الطلب إلى «${ORDER_STATUS_LABELS[s] || s}»`)}
                      >
                        {busy === `q-${s}`
                          ? 'جاري التحديث…'
                          : s === 'SHIPPED'
                            ? '🚚 تم الشحن'
                            : s === 'OUT_FOR_DELIVERY'
                              ? '🛵 خرج للتوصيل'
                              : s === 'DELIVERED'
                                ? '✅ تم التوصيل'
                                : ORDER_STATUS_LABELS[s] || s}
                      </button>
                    ))}
                    {order.status === 'DELIVERED' && (
                      <span className="ad-small" style={{ color: 'var(--ad-green)', fontWeight: 700 }}>تم توصيل الطلب للعميل ✓</span>
                    )}
                  </div>
                </div>

                <p className="ad-small ad-muted" style={{ margin: 0 }}>
                  {deliveryMode === 'COMPANY'
                    ? 'اختر شركة من القائمة أو اكتب اسمها. عند وجود رقم تتبع يظهر رابط التتبع للعميل تلقائيًا إذا كانت الشركة مضافة بنظام تتبع.'
                    : 'التوصيل بواسطة فريق SNAKE. لا تحتاج شركة شحن أو رقم تتبع. استخدم أزرار الحالة بالأعلى عند الشحن أو الخروج للتوصيل أو التسليم.'}
                </p>
                <div className="ad-row">
                  <button type="button" className="ad-btn ad-btn--dark" data-action="save-shipping" disabled={Boolean(busy)} onClick={saveShipping}>
                    {busy === 'shipping' ? 'جاري الحفظ…' : 'حفظ بيانات الشحن'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="ad-card">
            <div className="ad-card-head">
              <div>
                <h2>الخط الزمني للطلب</h2>
                <p>كل التغييرات موثقة بالتاريخ والمسؤول</p>
              </div>
              <label className="ad-check">
                <input type="checkbox" checked={showInternalEvents} onChange={(e) => setShowInternalEvents(e.target.checked)} />
                إظهار الداخلي
              </label>
            </div>
            <div className="ad-card-body">
              {visibleEvents.length === 0 ? (
                <div className="ad-empty">لا توجد أحداث مسجلة.</div>
              ) : (
                <div className="ad-timeline">
                  {visibleEvents.map((e) => (
                    <div key={e.id} className={`ad-timeline-item${e.visibility === 'CUSTOMER' ? ' is-customer' : ''}`}>
                      <b>
                        {EVENT_LABELS[e.type] || e.type}
                        {e.visibility === 'INTERNAL' && <span className="ad-badge ad-badge--muted" style={{ marginRight: 6 }}>داخلي</span>}
                      </b>
                      <time>{fmtDateTime(e.createdAt)}{e.admin ? ` · ${e.admin.name}` : ''}</time>
                      {(e.fromStatus || e.toStatus) && (
                        <p>
                          {e.fromStatus ? `${ORDER_STATUS_LABELS[e.fromStatus] || e.fromStatus} → ` : ''}
                          {e.toStatus ? ORDER_STATUS_LABELS[e.toStatus] || e.toStatus : ''}
                        </p>
                      )}
                      {(e.previousValue || e.newValue) && (
                        <p>{e.previousValue ? `${PAYMENT_STATUS_LABELS[e.previousValue] || e.previousValue} → ` : ''}{e.newValue ? PAYMENT_STATUS_LABELS[e.newValue] || e.newValue : ''}</p>
                      )}
                      {e.note && <p>{e.note}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="ad-stack">
          <div className="ad-card">
            <div className="ad-card-head">
              <h2>بيانات العميل</h2>
              {customerHref && <Link href={customerHref} className="ad-btn ad-btn--sm">ملف العميل ↗</Link>}
            </div>
            <div className="ad-card-body ad-stack">
              <dl className="ad-kv">
                <dt>الاسم</dt>
                <dd>{order.customerName}</dd>
                <dt>الهاتف</dt>
                <dd><a href={`tel:${order.phone}`} className="ad-input-ltr" style={{ textDecoration: 'underline' }}>{order.phone}</a></dd>
                {order.email && (<><dt>البريد</dt><dd className="ad-input-ltr">{order.email}</dd></>)}
                <dt>المحافظة</dt>
                <dd>{order.city}</dd>
                <dt>العنوان</dt>
                <dd style={{ fontWeight: 500, lineHeight: 1.7 }}>{order.address}</dd>
                {order.notes && (<><dt>ملاحظات العميل</dt><dd style={{ fontWeight: 500 }}>{order.notes}</dd></>)}
              </dl>
              <div className="ad-row">
                <a className="ad-btn ad-btn--sm" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`مرحبًا ${order.customerName}، بخصوص طلبك ${order.number} من SNAKE`)}`} target="_blank" rel="noreferrer">
                  واتساب
                </a>
                <a className="ad-btn ad-btn--sm" href={`tel:${order.phone}`}>اتصال</a>
              </div>
            </div>
          </div>

          {canEdit && (
            <div className="ad-card">
              <div className="ad-card-head">
                <h2>ملاحظات داخلية</h2>
              </div>
              <div className="ad-card-body ad-stack">
                <textarea
                  ref={noteRef}
                  className="ad-textarea"
                  data-note-input
                  placeholder="أضف ملاحظة داخلية (لا تظهر للعميل)…"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  style={{ minHeight: 70 }}
                />
                <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" data-action="add-note" disabled={!note.trim() || Boolean(busy)} onClick={addNote}>
                  {busy === 'note' ? 'جاري الإضافة…' : 'إضافة الملاحظة'}
                </button>
                {order.adminNotes.length === 0 ? (
                  <div className="ad-muted">لا توجد ملاحظات داخلية.</div>
                ) : (
                  <div className="ad-list">
                    {order.adminNotes.map((n) => (
                      <div className="ad-list-item" key={n.id} style={{ padding: '9px 0' }}>
                        <div className="ad-list-main">
                          <p style={{ color: 'var(--ad-ink-2)' }}>{n.body}</p>
                          <span className="ad-small ad-muted">{n.admin?.name || 'فريق الإدارة'} · {fmtDateTime(n.createdAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {risk && (
            <div className="ad-card" data-card="risk">
              <div className="ad-card-head">
                <h2>مؤشر المخاطر</h2>
                <span className={`ad-badge ${risk.level === 'HIGH' ? 'ad-badge--red' : risk.level === 'MEDIUM' ? 'ad-badge--amber' : 'ad-badge--green'}`}>
                  {risk.level === 'HIGH' ? 'مرتفع' : risk.level === 'MEDIUM' ? 'متوسط' : 'منخفض'} · {risk.score}
                </span>
              </div>
              <div className="ad-card-body">
                <p className="ad-small ad-muted" style={{ marginTop: 0 }}>مؤشر استرشادي فقط — لا يرفض الطلب تلقائيًا.</p>
                {risk.factors.length > 0 ? (
                  <ul style={{ margin: 0, paddingRight: 18, fontSize: 12, lineHeight: 1.8 }}>
                    {risk.factors.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                ) : (
                  <div className="ad-small ad-muted">لا توجد عوامل مخاطرة مسجلة.</div>
                )}
              </div>
            </div>
          )}

          <div className="ad-card">
            <div className="ad-card-head"><h2>ملخص سريع</h2></div>
            <div className="ad-card-body">
              <dl className="ad-kv">
                <dt>حالة الدفع</dt>
                <dd><span className={`ad-badge ${paymentBadgeClass(order.paymentStatus)}`}>{PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}</span></dd>
                <dt>حالة الطلب</dt>
                <dd><span className={`ad-badge ${statusBadgeClass(order.status)}`}>{ORDER_STATUS_LABELS[order.status] || order.status}</span></dd>
                <dt>التجهيز</dt>
                <dd>{FULFILLMENT_LABELS[order.fulfillmentStatus] || order.fulfillmentStatus}</dd>
                <dt>طريقة الدفع</dt>
                <dd>{PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}</dd>
                <dt>طريقة التوصيل</dt>
                <dd>{order.shippingProvider ? `شركة شحن — ${order.shippingProvider}` : 'توصيل SNAKE'}</dd>
                <dt>رقم التتبع</dt>
                <dd>{order.trackingNumber || '—'}</dd>
              </dl>
            </div>
          </div>
        </div>
      </div>

      {canEdit && (
        <div className="ad-quick-bar" data-quick-bar aria-label="إجراءات سريعة للطلب">
          {canConfirm && (
            <button type="button" className="ad-btn ad-btn--green ad-btn--sm" data-quick-action="confirm" disabled={Boolean(busy)} onClick={() => void quickStatus('CONFIRMED', {}, 'تم تأكيد الطلب')}>
              ✓ تأكيد الطلب
            </button>
          )}
          {canShip && (
            <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" data-quick-action="ship" disabled={Boolean(busy)} onClick={() => void quickStatus('SHIPPED', {}, 'تم تعليم الطلب كمشحون')}>
              🚚 تم الشحن
            </button>
          )}
          {canOutForDelivery && (
            <button type="button" className="ad-btn ad-btn--dark ad-btn--sm" data-quick-action="out-for-delivery" disabled={Boolean(busy)} onClick={() => void quickStatus('OUT_FOR_DELIVERY', {}, 'الطلب الآن خارج للتوصيل')}>
              🛵 خرج للتوصيل
            </button>
          )}
          {canDeliver && (
            <button type="button" className="ad-btn ad-btn--green ad-btn--sm" data-quick-action="deliver" disabled={Boolean(busy)} onClick={() => void quickStatus('DELIVERED', {}, 'تم تسليم الطلب للعميل')}>
              📦 تم التوصيل
            </button>
          )}
          <button
            type="button"
            className="ad-btn ad-btn--sm"
            data-quick-action="tracking"
            onClick={() => {
              shippingCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          >
            🚚 الشحن والتوصيل
          </button>
          <button
            type="button"
            className="ad-btn ad-btn--sm"
            data-quick-action="note"
            onClick={() => {
              noteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              noteRef.current?.focus();
            }}
          >
            📝 ملاحظة
          </button>
          {canCancel && (
            <button type="button" className="ad-btn ad-btn--red ad-btn--sm" data-quick-action="cancel" disabled={Boolean(busy)} onClick={openCancel}>
              ✕ إلغاء
            </button>
          )}
        </div>
      )}

      {returnOpen && (
        <Modal
          title={`تسجيل مرتجع — ${order.number}`}
          onClose={() => { if (busy !== 'return') setReturnOpen(false); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setReturnOpen(false)} disabled={busy === 'return'}>تراجع</button>
              <button type="button" className="ad-btn ad-btn--dark" data-action="submit-return" disabled={busy === 'return'} onClick={() => void submitReturn()}>
                {busy === 'return' ? 'جاري التسجيل…' : 'تسجيل المرتجع'}
              </button>
            </>
          }
        >
          <div className="ad-stack">
            <div className="ad-alert ad-alert--info">اختر القطع والكميات المرتجعة. إرجاع المخزون يتم عند استلام المرتجع، والاسترداد يُسجل عند إكماله.</div>
            {order.items.map((it) => {
              const max = it.qty;
              return (
                <div key={it.id} className="ad-row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ flex: 1, minWidth: 160 }}>
                    <b style={{ fontSize: 13 }}>{it.name}</b>
                    <div className="ad-small ad-muted">مقاس {it.size} · متاح للإرجاع حتى {max}</div>
                  </div>
                  <input
                    className="ad-input ad-input-ltr"
                    type="number"
                    min={0}
                    max={max}
                    style={{ width: 74 }}
                    value={returnQty[it.id] ?? 0}
                    onChange={(e) => setReturnQty({ ...returnQty, [it.id]: Math.min(max, Math.max(0, Math.floor(Number(e.target.value) || 0))) })}
                    aria-label={`كمية مرتجع ${it.name}`}
                  />
                  <label className="ad-check" style={{ fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(returnRestockChoice[it.id])}
                      onChange={(e) => setReturnRestockChoice({ ...returnRestockChoice, [it.id]: e.target.checked })}
                    />
                    إرجاع للمخزون
                  </label>
                </div>
              );
            })}
            <label className="ad-field">
              <span>سبب المرتجع (مطلوب)</span>
              <input className="ad-input" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="مثال: مقاس غير مناسب" />
            </label>
            <label className="ad-field">
              <span>ملاحظة (اختياري)</span>
              <input className="ad-input" value={returnNote} onChange={(e) => setReturnNote(e.target.value)} />
            </label>
          </div>
        </Modal>
      )}

      {cancelOpen && (
        <Modal
          title={`إلغاء الطلب — ${order.number}`}
          size="ad-modal--sm"
          onClose={() => { if (busy !== 'q-CANCELLED') setCancelOpen(false); }}
          footer={
            <>
              <button type="button" className="ad-btn" onClick={() => setCancelOpen(false)} disabled={busy === 'q-CANCELLED'}>تراجع</button>
              <button
                type="button"
                className="ad-btn ad-btn--red"
                data-confirm-cancel
                disabled={cancelReason.trim().length < 2 || busy === 'q-CANCELLED'}
                onClick={() => void submitCancel()}
              >
                {busy === 'q-CANCELLED' ? 'جاري الإلغاء…' : 'تأكيد إلغاء الطلب'}
              </button>
            </>
          }
        >
          <div className="ad-stack">
            <div className="ad-alert ad-alert--warn">
              سيتم إلغاء الطلب {order.number} وإرجاع المخزون المرتبط به إذا كانت إعدادات الطلبات تسمح بذلك. لا يمكن التراجع عن الإلغاء من الإجراءات القياسية.
            </div>
            <label className="ad-field">
              <span>سبب الإلغاء (مطلوب ويظهر في الخط الزمني)</span>
              <textarea
                className="ad-textarea"
                data-cancel-reason
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="مثال: بناءً على طلب العميل عبر واتساب"
              />
            </label>
          </div>
        </Modal>
      )}
    </div>
  );
}
