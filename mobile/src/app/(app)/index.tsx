import { Redirect, useRouter } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiQuery } from '@/api/hooks';
import type { OverviewResponse } from '@/api/types';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatMoney, orderStatusLabel, orderTone, paymentStatusLabel, timeAgo } from '@/lib/format';
import { canSeeTab, firstAllowedTab } from '@/lib/navigation';
import { colors, font, monoFont, radius, spacing } from '@/lib/theme';

export default function DashboardScreen() {
  const router = useRouter();
  const { permissions } = useSessionSafe();
  const query = useApiQuery<OverviewResponse>(['overview'], '/api/admin/overview');
  const canSeeOverview = canSeeTab('index', permissions);

  if (!canSeeOverview) {
    const fallback = firstAllowedTab(permissions);
    return <Redirect href={(fallback === 'index' ? '/more' : `/${fallback}`) as never} />;
  }

  const data = query.data;
  const refreshing = query.isRefetching && !query.isLoading;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void query.refetch()}>
      <PageHeader kicker="OVERVIEW / 01" title="لوحة التحكم" />
      {query.isLoading && !data ? (
        <LoadingBlock />
      ) : query.isError && !data ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : data ? (
        <>
          <View style={styles.kpiGrid}>
            <Kpi label="إجمالي الإيرادات" value={formatMoney(data.totalRevenue)} hint={`محصّل ${formatMoney(data.collectedRevenue)}`} featured />
            <Kpi label="الطلبات" value={String(data.totalOrders)} hint={`${data.activeOrders} نشط`} />
            <Kpi label="بانتظار الدفع" value={String(data.pendingPayments)} hint={formatMoney(data.pendingRevenue)} />
            <Kpi label="متوسط الطلب" value={formatMoney(data.aov)} hint={`${data.paidOrders} طلب مدفوع`} />
          </View>

          {data.attention.verificationOrders > 0 ? (
            <Card onPress={() => router.push('/orders')} style={styles.alertCard}>
              <Text style={styles.alertTitle}>{data.attention.verificationOrders} طلب بانتظار مراجعة الدفع</Text>
              <Text style={styles.muted}>اضغط لعرض الطلبات</Text>
            </Card>
          ) : null}

          <SectionTitle right={<Text style={styles.link} onPress={() => router.push('/notifications')}>الإشعارات ({data.unreadNotifications})</Text>}>
            آخر الطلبات
          </SectionTitle>
          {data.recentOrders.length === 0 ? (
            <EmptyState title="لا توجد طلبات بعد" message="ستظهر الطلبات الجديدة هنا تلقائيًا." />
          ) : (
            data.recentOrders.map((order) => (
              <Card key={order.id} onPress={() => router.push(`/orders/${order.id}`)}>
                <View style={styles.rowBetween}>
                  <Text style={styles.orderNumber}>#{order.number}</Text>
                  <Text style={styles.amount}>{formatMoney(order.total)}</Text>
                </View>
                <Text style={styles.muted}>
                  {order.customerName} · {order.city} · {timeAgo(order.createdAt)}
                </Text>
                <View style={styles.badgeRow}>
                  <Badge label={orderStatusLabel(order.status)} tone={orderTone(order.status)} />
                  <Badge label={paymentStatusLabel(order.paymentStatus)} tone={orderTone(order.paymentStatus)} />
                </View>
              </Card>
            ))
          )}

          <SectionTitle>تنبيهات المخزون</SectionTitle>
          {data.outOfStock.length === 0 && data.lowStock.length === 0 ? (
            <Card>
              <Text style={styles.muted}>المخزون في النطاق الطبيعي.</Text>
            </Card>
          ) : (
            [...data.outOfStock.map((item) => ({ ...item, out: true, threshold: 0 })), ...data.lowStock.filter((item) => !item.out)].slice(0, 8).map((item, index) => (
              <Card key={`${item.productId}-${item.size}-${index}`} onPress={() => router.push('/inventory')}>
                <View style={styles.rowBetween}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Badge label={item.out ? 'نفد' : `باقي ${item.stock}`} tone={item.out ? 'danger' : 'warning'} />
                </View>
                <Text style={styles.muted}>مقاس {item.size}</Text>
              </Card>
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}

function Kpi({ label, value, hint, featured = false }: { label: string; value: string; hint?: string; featured?: boolean }) {
  return (
    <View style={[styles.kpi, featured && styles.kpiFeatured]}>
      <Text style={[styles.kpiLabel, featured && styles.kpiLabelFeatured]}>{label}</Text>
      <Text style={[styles.kpiValue, featured && styles.kpiValueFeatured]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint ? <Text style={[styles.kpiHint, featured && styles.kpiLabelFeatured]}>{hint}</Text> : null}
    </View>
  );
}

// Local import to avoid a circular import in tests.
import { useSession } from '@/auth/AuthProvider';
function useSessionSafe() {
  return useSession();
}

const styles = StyleSheet.create({
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(3) },
  kpi: { flexGrow: 1, flexBasis: '46%', backgroundColor: colors.paper, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: spacing(4) },
  kpiFeatured: { flexBasis: '100%', backgroundColor: colors.charcoal, borderColor: colors.charcoal },
  kpiLabel: { fontFamily: monoFont, fontSize: font.xs, letterSpacing: 1, color: colors.muted, marginBottom: spacing(2) },
  kpiLabelFeatured: { color: colors.grey },
  kpiValue: { fontSize: font.xl, fontWeight: '800', color: colors.charcoal },
  kpiValueFeatured: { color: colors.bone },
  kpiHint: { fontSize: font.xs, color: colors.grey, marginTop: spacing(1) },
  alertCard: { marginTop: spacing(3), backgroundColor: colors.warningSoft, borderColor: colors.warningSoft },
  alertTitle: { fontSize: font.md, fontWeight: '700', color: colors.warning },
  muted: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1) },
  link: { fontSize: font.sm, color: colors.moss, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing(2) },
  orderNumber: { fontSize: font.lg, fontWeight: '800', color: colors.charcoal },
  amount: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginTop: spacing(2) },
  itemName: { fontSize: font.md, fontWeight: '700', color: colors.charcoal, flex: 1 },
});
