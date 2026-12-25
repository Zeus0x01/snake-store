import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { OrderDetailResponse, OrderEvent } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, Chip, Divider, ErrorState, Field, KeyValue, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import {
  formatDateTime,
  formatMoney,
  fulfillmentStatusLabel,
  orderStatusLabel,
  orderTone,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/lib/format';
import { FULFILLMENT_STATUS_OPTIONS, getOrderActions, statusOptionsFor } from '@/lib/orders';
import { colors, font, spacing } from '@/lib/theme';

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { permissions } = useSession();
  const orderId = String(id || '');
  const query = useApiQuery<OrderDetailResponse>(['order', orderId], `/api/admin/orders/${orderId}`, { enabled: !!orderId });

  const updateOrder = useApiMutation(
    (api, vars: Record<string, unknown>) => api.patch('/api/admin/orders', { id: orderId, ...vars }),
    [['order', orderId], ['orders'], ['overview']],
  );

  const order = query.data?.order;
  const actions = order ? getOrderActions(permissions, order) : { canEdit: false, canRefund: false, canViewFinance: false };
  const [trackingProvider, setTrackingProvider] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);

  useEffect(() => {
    if (!order) return;
    setTrackingProvider(order.shippingProvider || '');
    setTrackingNumber(order.trackingNumber || '');
  }, [order?.id, order?.shippingProvider, order?.trackingNumber]);

  const run = async (vars: Record<string, unknown>, successText: string, confirmText?: string) => {
    const execute = async () => {
      setFeedback(null);
      try {
        await updateOrder.mutateAsync(vars);
        setFeedback({ text: successText, tone: 'moss' });
      } catch (e) {
        setFeedback({ text: errorMessage(e), tone: 'danger' });
      }
    };
    if (confirmText) {
      Alert.alert('تأكيد', confirmText, [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'تأكيد', onPress: () => void execute() },
      ]);
    } else {
      await execute();
    }
  };

  if (query.isLoading) {
    return (
      <Screen>
        <PageHeader kicker="ORDER" title="تفاصيل الطلب" />
        <LoadingBlock />
      </Screen>
    );
  }
  if (query.isError || !order) {
    return (
      <Screen>
        <PageHeader kicker="ORDER" title="تفاصيل الطلب" />
        <ErrorState message={errorMessage(query.error) || 'الطلب غير موجود'} onRetry={() => void query.refetch()} />
        <Button label="رجوع" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  const status = order.status;
  const busy = updateOrder.isPending;
  const risk = query.data?.risk;
  const returns = query.data?.returns || [];
  const exchanges = query.data?.exchanges || [];

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader
        kicker={`ORDER / ${order.number}`}
        title={order.customerName}
        right={<Badge label={formatMoney(order.total)} tone="moss" />}
      />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />

      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}

      <View style={styles.badges}>
        <Badge label={orderStatusLabel(order.status)} tone={orderTone(order.status)} />
        <Badge label={paymentStatusLabel(order.paymentStatus)} tone={orderTone(order.paymentStatus)} />
        <Badge label={fulfillmentStatusLabel(order.fulfillmentStatus)} tone="neutral" />
      </View>

      <Card>
        <KeyValue label="الهاتف" value={order.phone || '—'} />
        <KeyValue label="المدينة" value={order.city || '—'} />
        <KeyValue label="العنوان" value={order.address || '—'} />
        {order.email ? <KeyValue label="البريد" value={order.email} /> : null}
        <KeyValue label="طريقة الدفع" value={paymentMethodLabel(order.paymentMethod)} />
        <KeyValue label="تاريخ الطلب" value={formatDateTime(order.createdAt)} />
        {order.notes ? <KeyValue label="ملاحظة العميل" value={order.notes} /> : null}
      </Card>

      <SectionTitle>المنتجات</SectionTitle>
      <Card>
        {order.items.map((item) => (
          <View key={item.id} style={styles.itemRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.muted}>
                مقاس {item.size} · {item.qty} × {formatMoney(item.price)}
              </Text>
            </View>
            <Text style={styles.itemTotal}>{formatMoney(item.price * item.qty)}</Text>
          </View>
        ))}
        <Divider />
        <KeyValue label="المجموع الفرعي" value={formatMoney(order.subtotal)} />
        <KeyValue label="الشحن" value={formatMoney(order.shipping)} />
        {order.discountAmount ? <KeyValue label="الخصم" value={`- ${formatMoney(order.discountAmount)}`} /> : null}
        <KeyValue label="الإجمالي" value={formatMoney(order.total)} valueStyle={styles.totalValue} />
      </Card>

      {risk ? (
        <>
          <SectionTitle>مؤشر مخاطر الطلب</SectionTitle>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.itemName}>المستوى: {risk.level}</Text>
              <Badge label={`${risk.score}/100`} tone={risk.level === 'HIGH' ? 'danger' : risk.level === 'MEDIUM' ? 'warning' : 'moss'} />
            </View>
            {risk.factors?.map((factor, index) => (
              <Text key={index} style={styles.muted}>
                • {factor.label} ({factor.weight})
              </Text>
            ))}
            <Text style={styles.hint}>مؤشر استرشادي فقط — لا يرفض الطلب تلقائيًا.</Text>
          </Card>
        </>
      ) : null}

      {returns.length > 0 || exchanges.length > 0 ? (
        <>
          <SectionTitle>المرتجعات والاستبدالات</SectionTitle>
          <Card>
            {returns.map((r) => (
              <KeyValue key={r.id} label="مرتجع" value={`${r.status} · ${formatDateTime(r.createdAt)}`} />
            ))}
            {exchanges.map((r) => (
              <KeyValue key={r.id} label="استبدال" value={`${r.status} · ${formatDateTime(r.createdAt)}`} />
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>تحديث الحالة</SectionTitle>
      {!actions.canEdit ? <Notice text="حسابك لا يملك صلاحية تعديل الطلبات — العرض للقراءة فقط." tone="warning" /> : null}
      <Card>
        <Text style={styles.label}>حالة الطلب</Text>
        <View style={styles.chips}>
          {statusOptionsFor(status).map((option) => (
            <Chip
              key={option}
              label={orderStatusLabel(option)}
              active={option === status}
              onPress={() => {
                if (!actions.canEdit || busy || option === status) return;
                void run({ status: option }, `تم تحديث حالة الطلب إلى: ${orderStatusLabel(option)}`, option === 'CANCELLED' ? 'سيتم إلغاء الطلب وإرجاع المخزون. متابعة؟' : undefined);
              }}
            />
          ))}
        </View>

        <Divider />
        <Text style={styles.label}>حالة التجهيز</Text>
        <View style={styles.chips}>
          {FULFILLMENT_STATUS_OPTIONS.map((option) => (
            <Chip
              key={option}
              label={fulfillmentStatusLabel(option)}
              active={option === order.fulfillmentStatus}
              onPress={() => {
                if (!actions.canEdit || busy || option === order.fulfillmentStatus) return;
                void run({ fulfillmentStatus: option }, `تم تحديث حالة التجهيز إلى: ${fulfillmentStatusLabel(option)}`);
              }}
            />
          ))}
        </View>

        {actions.canEdit && order.paymentStatus !== 'PAID' && order.paymentStatus !== 'REFUNDED' ? (
          <>
            <Divider />
            <Text style={styles.label}>الدفع</Text>
            <View style={styles.actionsRow}>
              <Button label="تأكيد الدفع" variant="moss" small loading={busy} onPress={() => void run({ paymentStatus: 'PAID' }, 'تم تأكيد الدفع', 'تأكيد استلام مبلغ الطلب؟')} style={{ flex: 1 }} />
              <Button label="رفض الدفع" variant="secondary" small loading={busy} onPress={() => void run({ paymentStatus: 'REJECTED', overrideReason: 'مرفوض من تطبيق الإدارة' }, 'تم رفض الدفع', 'رفض إثبات الدفع؟')} style={{ flex: 1 }} />
            </View>
          </>
        ) : null}
      </Card>

      {actions.canEdit ? (
        <>
          <SectionTitle>الشحن والتتبع</SectionTitle>
          <Card>
            <Field label="مزود الشحن" value={trackingProvider} onChangeText={setTrackingProvider} placeholder="مثال: Bosta / Aramex" autoCapitalize="none" />
            <Field label="رقم التتبع" value={trackingNumber} onChangeText={setTrackingNumber} placeholder="Tracking number" autoCapitalize="characters" />
            <Button
              label="حفظ بيانات الشحن"
              variant="primary"
              loading={busy}
              onPress={() => void run({ shippingProvider: trackingProvider.trim(), trackingNumber: trackingNumber.trim() }, 'تم حفظ بيانات الشحن')}
            />
          </Card>

          <SectionTitle>ملاحظة داخلية</SectionTitle>
          <Card>
            <Field value={note} onChangeText={setNote} placeholder="أضف ملاحظة للفريق…" multiline maxLength={2000} />
            <Button
              label="إضافة الملاحظة"
              variant="secondary"
              loading={busy}
              disabled={!note.trim()}
              onPress={async () => {
                const text = note.trim();
                if (!text) return;
                await run({ internalNote: text }, 'تمت إضافة الملاحظة');
                setNote('');
              }}
            />
          </Card>
        </>
      ) : null}

      <SectionTitle>السجل الزمني</SectionTitle>
      <Card>
        {(order.events || []).length === 0 ? (
          <Text style={styles.muted}>لا توجد أحداث مسجّلة.</Text>
        ) : (
          (order.events || []).map((event: OrderEvent, index: number) => (
            <View key={event.id} style={[styles.eventRow, index === 0 && { paddingTop: 0 }]}>
              <Text style={styles.eventType}>{event.type}</Text>
              <Text style={styles.muted}>
                {formatDateTime(event.createdAt)}
                {event.admin?.name ? ` · ${event.admin.name}` : ''}
              </Text>
              {event.note ? <Text style={styles.eventNote}>{event.note}</Text> : null}
            </View>
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginBottom: spacing(3) },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(3), paddingVertical: spacing(2) },
  itemName: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  muted: { fontSize: font.sm, color: colors.muted, marginTop: 2, lineHeight: 19 },
  itemTotal: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
  totalValue: { fontSize: font.lg, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  hint: { fontSize: font.xs, color: colors.grey, marginTop: spacing(2) },
  label: { fontSize: font.xs, color: colors.muted, marginBottom: spacing(2) },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  actionsRow: { flexDirection: 'row', gap: spacing(3) },
  eventRow: { paddingVertical: spacing(2), borderTopWidth: 1, borderTopColor: colors.line },
  eventType: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
  eventNote: { fontSize: font.sm, color: colors.charcoal, marginTop: 2 },
});
