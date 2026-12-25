import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiQuery } from '@/api/hooks';
import type { FinanceDashboard, FinanceResponse } from '@/api/types';
import { Badge, Button, Card, Chip, Divider, ErrorState, KeyValue, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatMoneyText } from '@/lib/format';
import { colors, font, radius, spacing } from '@/lib/theme';

const PERIODS = [
  { value: 'today', label: 'اليوم' },
  { value: '7d', label: '7 أيام' },
  { value: '30d', label: '30 يومًا' },
  { value: 'month', label: 'هذا الشهر' },
  { value: 'last_month', label: 'الشهر الماضي' },
];

export default function FinanceScreen() {
  const router = useRouter();
  const [period, setPeriod] = useState('30d');
  const query = useApiQuery<FinanceResponse>(['finance', period], `/api/admin/finance?period=${period}`);

  const data: FinanceDashboard | undefined = query.data?.finance;
  const pnl = data?.pnl || {};

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader kicker="BUSINESS / 01" title="المالية" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      <View style={styles.chips}>
        {PERIODS.map((p) => (
          <Chip key={p.value} label={p.label} active={period === p.value} onPress={() => setPeriod(p.value)} />
        ))}
      </View>

      {query.isLoading && !data ? (
        <LoadingBlock />
      ) : query.isError && !data ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : data ? (
        <>
          <Notice text="عرض للقراءة فقط — التعديلات المالية (المصروفات، رأس المال، المرتجعات المالية) تُدار من لوحة الويب." />
          <View style={styles.grid}>
            <Metric label="صافي الإيرادات" value={formatMoneyText(data.overview.netRevenue)} featured />
            <Metric label="صافي الربح" value={formatMoneyText(data.overview.netProfit)} hint={`هامش ${data.overview.profitMarginPct}%`} />
            <Metric label="إجمالي الربح" value={formatMoneyText(data.overview.grossProfit)} />
            <Metric label="مصروفات التشغيل" value={formatMoneyText(data.overview.operatingExpenses)} />
            <Metric label="مصروف الإعلانات" value={formatMoneyText(data.overview.advertisingSpend)} />
            <Metric label="ROAS" value={String(data.overview.roas)} />
            <Metric label="النقد المتاح" value={formatMoneyText(data.overview.availableCash)} />
            <Metric label="قيمة المخزون" value={formatMoneyText(data.overview.inventoryValuation)} />
            <Metric label="الطلبات" value={String(data.overview.totalOrders)} hint={`${data.overview.recognizedOrders} معترف بها`} />
            <Metric label="متوسط الطلب" value={formatMoneyText(data.overview.averageOrderValue)} />
          </View>

          <SectionTitle>قائمة الأرباح والخسائر</SectionTitle>
          <Card>
            <KeyValue label="مبيعات المنتجات" value={formatMoneyText(pnl.grossProductSales as string)} />
            <KeyValue label="إيراد الشحن" value={formatMoneyText(pnl.shippingRevenue as string)} />
            <KeyValue label="إجمالي الإيرادات" value={formatMoneyText(pnl.grossRevenue as string)} />
            <KeyValue label="الخصومات" value={formatMoneyText(pnl.discounts as string)} />
            <KeyValue label="المرتجعات المالية" value={formatMoneyText(pnl.refunds as string)} />
            <KeyValue label="صافي الإيرادات" value={formatMoneyText(pnl.netRevenue as string)} />
            <Divider />
            <KeyValue label="تكلفة البضاعة" value={formatMoneyText(pnl.cogs as string)} />
            <KeyValue label="إجمالي الربح" value={formatMoneyText(pnl.grossProfit as string)} />
            <KeyValue label="تكاليف التجهيز" value={formatMoneyText(pnl.fulfillmentCosts as string)} />
            <KeyValue label="مصروفات يدوية" value={formatMoneyText(pnl.operatingExpensesManual as string)} />
            <KeyValue label="خسائر مخزون" value={formatMoneyText(pnl.inventoryLossCost as string)} />
            <KeyValue label="الربح التشغيلي" value={formatMoneyText(pnl.operatingProfit as string)} />
            <KeyValue label="مصروف الإعلانات" value={formatMoneyText(pnl.advertisingSpend as string)} />
            <KeyValue label="صافي الربح" value={formatMoneyText(pnl.netProfit as string)} valueStyle={{ fontWeight: '800', fontSize: font.lg }} />
            <KeyValue label="نقطة التعادل ROAS" value={String(pnl.breakEvenRoas ?? '—')} />
            <KeyValue label="هامش المساهمة" value={formatMoneyText(pnl.contributionMargin as string)} />
            <KeyValue label="طلبات ملغاة" value={String(pnl.cancelledOrders ?? 0)} />
            <KeyValue label="طلبات مسترجعة" value={String(pnl.returnedOrRefundedOrders ?? 0)} />
          </Card>

          <SectionTitle>التسويق</SectionTitle>
          <Card>
            <KeyValue label="صرف Meta" value={formatMoneyText(data.marketing.metaSpend as string)} />
            <KeyValue label="صرف يدوي" value={formatMoneyText(data.marketing.manualAdSpend as string)} />
            <KeyValue label="إيراد منسوب" value={formatMoneyText(data.marketing.attributedRevenue as string)} />
            <KeyValue label="ROAS Meta" value={String(data.marketing.metaRoas ?? '—')} />
            <KeyValue label="CPA" value={String(data.marketing.cpa ?? '—')} />
            <KeyValue label="CAC" value={String(data.marketing.cac ?? '—')} />
            <KeyValue label="تحويلات Meta" value={String(data.marketing.trackedOrders ?? 0)} />
          </Card>
          <Badge label={`النطاق: ${data.range?.label || period}`} tone="neutral" />
        </>
      ) : null}
    </Screen>
  );
}

function Metric({ label, value, hint, featured = false }: { label: string; value: string; hint?: string; featured?: boolean }) {
  return (
    <View style={[styles.metric, featured && styles.metricFeatured]}>
      <Text style={[styles.metricLabel, featured && { color: colors.grey }]}>{label}</Text>
      <Text style={[styles.metricValue, featured && { color: colors.bone }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {hint ? <Text style={[styles.metricHint, featured && { color: colors.grey }]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing(3) },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(3) },
  metric: { flexGrow: 1, flexBasis: '46%', backgroundColor: colors.paper, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: spacing(4) },
  metricFeatured: { flexBasis: '100%', backgroundColor: colors.charcoal, borderColor: colors.charcoal },
  metricLabel: { fontSize: font.xs, color: colors.muted, marginBottom: spacing(1.5) },
  metricValue: { fontSize: font.xl, fontWeight: '800', color: colors.charcoal },
  metricHint: { fontSize: font.xs, color: colors.grey, marginTop: spacing(1) },
});
