import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { API_URL } from '@/api/config';
import { errorMessage, useApiQuery } from '@/api/hooks';
import { Badge, Button, Card, Chip, EmptyState, ErrorState, KeyValue, LoadingBlock, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

type ReturnRow = {
  id: string;
  status?: string;
  reason?: string | null;
  orderNumber?: string | null;
  order?: { number?: string } | null;
  amount?: number | null;
  createdAt?: string;
  items?: { id?: string; name?: string; size?: string; qty?: number }[];
  [key: string]: unknown;
};

type ProviderRow = {
  id: string;
  name?: string;
  code?: string;
  enabled?: boolean;
  active?: boolean;
  isDefault?: boolean;
  trackingUrlTemplate?: string | null;
  [key: string]: unknown;
};

const TABS = [
  { value: 'returns', label: 'المرتجعات' },
  { value: 'exchanges', label: 'الاستبدالات' },
  { value: 'providers', label: 'مزودو الشحن' },
];

function statusTone(status: string): 'moss' | 'warning' | 'danger' | 'neutral' | 'success' {
  const s = status.toUpperCase();
  if (s === 'COMPLETED' || s === 'RECEIVED' || s === 'APPROVED') return 'success';
  if (s === 'PENDING' || s === 'REQUESTED' || s === 'IN_TRANSIT') return 'warning';
  if (s === 'REJECTED' || s === 'CANCELLED') return 'danger';
  return 'neutral';
}

export default function OperationsScreen() {
  const router = useRouter();
  const [tab, setTab] = useState('returns');

  const returns = useApiQuery<{ ok: true; returns: ReturnRow[] }>(['returns'], '/api/admin/returns');
  const exchanges = useApiQuery<{ ok: true; exchanges: ReturnRow[] }>(['exchanges'], '/api/admin/exchanges');
  const providers = useApiQuery<{ ok: true; providers: ProviderRow[] }>(['shipping-providers'], '/api/admin/shipping-providers');

  const active = tab === 'returns' ? returns : tab === 'exchanges' ? exchanges : providers;
  const rows = tab === 'returns' ? returns.data?.returns || [] : tab === 'exchanges' ? exchanges.data?.exchanges || [] : providers.data?.providers || [];

  return (
    <Screen
      refreshing={active.isRefetching}
      onRefresh={() => {
        void returns.refetch();
        void exchanges.refetch();
        void providers.refetch();
      }}
    >
      <PageHeader kicker="OPERATIONS / 01" title="العمليات والشحن" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      <View style={styles.chips}>
        {TABS.map((t) => (
          <Chip key={t.value} label={t.label} active={tab === t.value} onPress={() => setTab(t.value)} />
        ))}
      </View>

      {active.isLoading ? (
        <LoadingBlock />
      ) : active.isError && rows.length === 0 ? (
        <ErrorState message={errorMessage(active.error)} onRetry={() => void active.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title="لا توجد سجلات" message={tab === 'providers' ? 'أضف مزودي الشحن من لوحة الويب.' : 'ستظهر الطلبات الجديدة هنا.'} />
      ) : tab === 'providers' ? (
        (rows as ProviderRow[]).map((p) => (
          <Card key={p.id}>
            <View style={styles.rowBetween}>
              <Text style={styles.name}>{p.name || p.code || p.id}</Text>
              <Badge label={p.enabled === false || p.active === false ? 'متوقف' : 'مُهيَّأ'} tone={p.enabled === false || p.active === false ? 'neutral' : 'moss'} />
            </View>
            <KeyValue label="الكود" value={p.code || '—'} />
            {p.trackingUrlTemplate ? <Text style={styles.hint} numberOfLines={1}>{p.trackingUrlTemplate}</Text> : null}
          </Card>
        ))
      ) : (
        (rows as ReturnRow[]).map((r) => (
          <Card key={r.id}>
            <View style={styles.rowBetween}>
              <Text style={styles.name}>{r.orderNumber || r.order?.number ? `طلب #${r.orderNumber || r.order?.number}` : r.id}</Text>
              <Badge label={r.status || '—'} tone={statusTone(r.status || '')} />
            </View>
            {r.reason ? <Text style={styles.desc}>{r.reason}</Text> : null}
            {r.amount != null ? <KeyValue label="المبلغ" value={`EGP ${Number(r.amount).toLocaleString('en-US')}`} /> : null}
            {r.createdAt ? <Text style={styles.hint}>{formatDateTime(r.createdAt)}</Text> : null}
          </Card>
        ))
      )}

      <SectionTitle>إدارة متقدمة</SectionTitle>
      <Card>
        <Text style={styles.desc}>تسجيل المرتجعات والاستبدالات، وإكمال الاستلام أو الاسترداد، وإضافة مزودي الشحن تتم من صفحة العمليات في لوحة الويب.</Text>
        <Button label="فتح صفحة العمليات في لوحة الويب" variant="secondary" small onPress={() => void Linking.openURL(`${API_URL}/admin/operations`)} style={{ marginTop: spacing(3) }} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing(3) },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing(3) },
  name: { fontSize: font.md, fontWeight: '700', color: colors.charcoal, flexShrink: 1 },
  desc: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1), lineHeight: 19 },
  hint: { fontSize: font.xs, color: colors.grey, marginTop: spacing(1) },
});
