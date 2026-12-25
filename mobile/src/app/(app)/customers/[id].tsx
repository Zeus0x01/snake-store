import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { CustomerDetail } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, Divider, ErrorState, Field, KeyValue, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDate, formatDateTime, formatMoney, orderStatusLabel, orderTone } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

export default function CustomerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { hasPermission } = useSession();
  const customerId = String(id || '');
  const query = useApiQuery<{ ok: true; customer: CustomerDetail }>(['customer', customerId], `/api/admin/customers/${customerId}`, { enabled: !!customerId });

  const [tagsText, setTagsText] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);
  const customer = query.data?.customer;
  const canEdit = hasPermission('customers.edit');

  useEffect(() => {
    if (customer) setTagsText((customer.tags || customer.customTags || []).join(', '));
  }, [customer?.id]);

  const update = useApiMutation(
    (api, vars: Record<string, unknown>) => api.patch(`/api/admin/customers/${customerId}`, vars),
    [['customer', customerId], ['customers']],
  );

  const run = async (vars: Record<string, unknown>, text: string) => {
    setFeedback(null);
    try {
      await update.mutateAsync(vars);
      setFeedback({ text, tone: 'moss' });
      await query.refetch();
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  if (query.isLoading && !customer) {
    return (
      <Screen>
        <PageHeader kicker="CUSTOMER" title="ملف العميل" />
        <LoadingBlock />
      </Screen>
    );
  }
  if (query.isError || !customer) {
    return (
      <Screen>
        <PageHeader kicker="CUSTOMER" title="ملف العميل" />
        <ErrorState message={errorMessage(query.error) || 'العميل غير موجود'} onRetry={() => void query.refetch()} />
        <Button label="رجوع" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  const risk = customer.risk || { level: 'LOW', score: 0 };
  const busy = update.isPending;

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader kicker={`CUSTOMER / ${customer.name}`} title={customer.name} />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}

      <View style={styles.badges}>
        {customer.vip ? <Badge label="VIP" tone="moss" /> : null}
        {customer.isReturning ? <Badge label="عميل عائد" tone="success" /> : null}
        {customer.isNew ? <Badge label="عميل جديد" tone="neutral" /> : null}
        <Badge label={`مخاطر ${risk.level} (${risk.score})`} tone={risk.level === 'HIGH' ? 'danger' : risk.level === 'MEDIUM' ? 'warning' : 'moss'} />
      </View>

      <Card>
        <KeyValue label="الهاتف" value={customer.phone || '—'} />
        <KeyValue label="البريد" value={customer.email || '—'} />
        <KeyValue label="المدينة" value={customer.city || '—'} />
        <KeyValue label="القيمة الدائمة" value={formatMoney(customer.lifetimeValue)} />
        <KeyValue label="إجمالي الإنفاق" value={formatMoney(customer.totalSpent)} />
        <KeyValue label="عدد الطلبات" value={`${customer.ordersCount} (ملغي ${customer.cancelledOrders} · مرتجع ${customer.returnedOrders})`} />
        <KeyValue label="متوسط الطلب" value={formatMoney(customer.avgOrderValue)} />
        <KeyValue label="آخر طلب" value={formatDate(customer.lastOrderAt)} />
      </Card>

      <SectionTitle>مؤشر المخاطر (استرشادي)</SectionTitle>
      <Card>
        {(risk.factors || []).length === 0 ? (
          <Text style={styles.muted}>لا توجد عوامل مخاطر مسجّلة.</Text>
        ) : (
          (risk.factors || []).map((f, index) => (
            <KeyValue key={index} label={f.label} value={`${f.weight > 0 ? '+' : ''}${f.weight}`} />
          ))
        )}
        <Text style={styles.hint}>المؤشر يعتمد على سجل الطلبات والإلغاءات والمرتجعات فقط، ولا يرفض العملاء تلقائيًا.</Text>
      </Card>

      <SectionTitle>الوسوم والتصنيف</SectionTitle>
      <Card>
        <Field label="وسوم (مفصولة بفاصلة)" value={tagsText} onChangeText={setTagsText} editable={canEdit} placeholder="مثال: wholesale, cairo" autoCapitalize="none" />
        <View style={styles.actionsRow}>
          <Button
            label="حفظ الوسوم"
            small
            variant="primary"
            loading={busy}
            disabled={!canEdit}
            onPress={() => void run({ tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean) }, 'تم حفظ الوسوم')}
            style={{ flex: 1 }}
          />
          <Button
            label={customer.vip ? 'إلغاء VIP' : 'تعيين VIP'}
            small
            variant="secondary"
            loading={busy}
            disabled={!canEdit}
            onPress={() => void run({ vipOverride: customer.vip ? false : true }, 'تم تحديث تصنيف VIP')}
            style={{ flex: 1 }}
          />
        </View>
      </Card>

      <SectionTitle>ملاحظات الفريق</SectionTitle>
      <Card>
        {canEdit ? (
          <>
            <Field value={note} onChangeText={setNote} placeholder="أضف ملاحظة عن العميل…" multiline maxLength={1000} />
            <Button
              label="إضافة الملاحظة"
              small
              variant="moss"
              loading={busy}
              disabled={!note.trim()}
              onPress={async () => {
                const text = note.trim();
                if (!text) return;
                await run({ note: text }, 'تمت إضافة الملاحظة');
                setNote('');
              }}
            />
            <Divider />
          </>
        ) : null}
        {(customer.notes || []).length === 0 ? (
          <Text style={styles.muted}>لا توجد ملاحظات.</Text>
        ) : (
          (customer.notes || []).map((n) => (
            <View key={n.id} style={styles.noteRow}>
              <Text style={styles.noteBody}>{n.body}</Text>
              <View style={styles.noteMeta}>
                <Text style={styles.muted}>{n.admin?.name || '—'} · {formatDateTime(n.createdAt)}</Text>
                {canEdit ? (
                  <Text style={styles.delete} onPress={() => void run({ deleteNoteId: n.id }, 'تم حذف الملاحظة')}>
                    حذف
                  </Text>
                ) : null}
              </View>
            </View>
          ))
        )}
      </Card>

      <SectionTitle>الطلبات ({customer.orders?.length || 0})</SectionTitle>
      {(customer.orders || []).slice(0, 12).map((order) => (
        <Card key={order.id} onPress={() => router.push(`/orders/${order.id}`)}>
          <View style={styles.rowBetween}>
            <Text style={styles.orderNumber}>#{order.number}</Text>
            <Text style={styles.orderTotal}>{formatMoney(order.total)}</Text>
          </View>
          <View style={styles.badges}>
            <Badge label={orderStatusLabel(order.status)} tone={orderTone(order.status)} />
            <Text style={styles.muted}>{formatDate(order.createdAt)}</Text>
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing(2), marginBottom: spacing(3) },
  muted: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1) },
  hint: { fontSize: font.xs, color: colors.grey, marginTop: spacing(2), lineHeight: 17 },
  actionsRow: { flexDirection: 'row', gap: spacing(3) },
  noteRow: { paddingVertical: spacing(2), borderBottomWidth: 1, borderBottomColor: colors.line },
  noteBody: { fontSize: font.sm, color: colors.charcoal, lineHeight: 19 },
  noteMeta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing(1) },
  delete: { color: colors.danger, fontSize: font.xs, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderNumber: { fontSize: font.md, fontWeight: '800', color: colors.charcoal },
  orderTotal: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
});
