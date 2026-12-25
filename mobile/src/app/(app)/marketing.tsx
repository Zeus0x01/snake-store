import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { API_URL } from '@/api/config';
import { errorMessage, useApiQuery } from '@/api/hooks';
import type { MetaResponse } from '@/api/types';
import { Badge, Button, Card, Chip, Divider, ErrorState, KeyValue, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDateTime, formatMoneyText } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

const PERIODS = [
  { value: 'today', label: 'اليوم' },
  { value: '7d', label: '7 أيام' },
  { value: '30d', label: '30 يومًا' },
  { value: 'month', label: 'هذا الشهر' },
];

type MetaConnection = {
  status?: string;
  adAccountId?: string | null;
  adAccountName?: string | null;
  adAccountCurrency?: string | null;
  lastSyncAt?: string | null;
  lastError?: string | null;
  hasAccessToken?: boolean;
  hasCapiToken?: boolean;
  tokenExpiresAt?: string | null;
};

function renderValue(value: unknown): string {
  if (value == null) return '—';
  if (typeof value === 'number') return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (typeof value === 'string') return formatMoneyText(value);
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  return '—';
}

export default function MarketingScreen() {
  const router = useRouter();
  const [period, setPeriod] = useState('30d');
  const query = useApiQuery<MetaResponse>(['meta', period], `/api/admin/meta?period=${period}`);

  const meta = (query.data?.meta || {}) as Record<string, unknown>;
  const connection = (meta.connection || {}) as MetaConnection;
  const summary = meta.summary && typeof meta.summary === 'object' ? (meta.summary as Record<string, unknown>) : null;
  const finance = query.data?.finance;
  const connected = (connection.status || '').toUpperCase() === 'CONNECTED';
  const configured = Boolean(meta.config && typeof meta.config === 'object');

  return (
    <Screen refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
      <PageHeader kicker="BUSINESS / 02" title="التسويق و Meta Ads" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      <View style={styles.chips}>
        {PERIODS.map((p) => (
          <Chip key={p.value} label={p.label} active={period === p.value} onPress={() => setPeriod(p.value)} />
        ))}
      </View>

      {query.isLoading && !query.data ? (
        <LoadingBlock />
      ) : query.isError && !query.data ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : query.data ? (
        <>
          <SectionTitle>حالة الاتصال</SectionTitle>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Meta Ads</Text>
              <Badge label={connected ? 'متصل' : 'غير متصل'} tone={connected ? 'moss' : 'neutral'} />
            </View>
            <KeyValue label="حساب الإعلانات" value={connection.adAccountName || connection.adAccountId || '—'} />
            <KeyValue label="العملة" value={connection.adAccountCurrency || '—'} />
            <KeyValue label="آخر مزامنة ناجحة" value={formatDateTime(connection.lastSyncAt || null)} />
            <KeyValue label="رمز الوصول" value={connection.hasAccessToken ? 'محفوظ على الخادم' : 'غير مضبوط'} />
            <KeyValue label="Conversions API" value={connection.hasCapiToken ? 'مفعّل' : 'غير مفعّل'} />
            <KeyValue label="Pixel" value={String(meta.pixelId || '—')} />
            <KeyValue label="إعدادات Meta" value={configured ? 'محفوظة' : 'غير مضبوطة'} />
            {connection.lastError ? <Notice text={`آخر خطأ: ${connection.lastError}`} tone="danger" /> : null}
            <Button
              label="فتح إدارة Meta في لوحة الويب"
              variant="secondary"
              small
              onPress={() => void Linking.openURL(`${API_URL}/admin/marketing`)}
              style={{ marginTop: spacing(3) }}
            />
            <Text style={styles.hint}>ربط الحساب أو تغيير الرموز يتم من لوحة الويب فقط — التطبيق للعرض والمتابعة.</Text>
          </Card>

          {summary ? (
            <>
              <SectionTitle>ملخص الأداء ({String((meta.range as { label?: string } | undefined)?.label || period)})</SectionTitle>
              <Card>
                {Object.entries(summary)
                  .filter(([, value]) => typeof value !== 'object' || value === null)
                  .slice(0, 16)
                  .map(([key, value]) => (
                    <KeyValue key={key} label={key} value={renderValue(value)} />
                  ))}
              </Card>
            </>
          ) : (
            <Card>
              <Text style={styles.hint}>{connected ? 'لا توجد بيانات أداء لهذه الفترة بعد — شغّل مزامنة من لوحة الويب.' : 'اربط حساب Meta من لوحة الويب لعرض بيانات الأداء.'}</Text>
            </Card>
          )}

          {finance ? (
            <>
              <SectionTitle>الأثر المالي</SectionTitle>
              <Card>
                <KeyValue label="صرف الإعلانات" value={formatMoneyText(finance.pnl.advertisingSpend)} />
                <KeyValue label="إيراد Meta المنسوب" value={formatMoneyText(finance.marketing.attributedRevenue)} />
                <KeyValue label="ROAS Meta" value={String(finance.marketing.metaRoas)} />
                <KeyValue label="صافي الربح" value={formatMoneyText(finance.pnl.netProfit)} />
                <Divider />
                <KeyValue label="نقطة التعادل ROAS" value={String(finance.pnl.breakEvenRoas)} />
                <KeyValue label="النطاق" value={finance.range?.label || period} />
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing(3) },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing(2) },
  cardTitle: { fontSize: font.md, fontWeight: '800', color: colors.charcoal },
  hint: { fontSize: font.xs, color: colors.grey, marginTop: spacing(2), lineHeight: 17 },
});
