import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { errorMessage } from '@/api/hooks';
import type { CustomerRow, CustomersResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Card, Chip, EmptyState, ErrorState, Field, LoadingBlock, PageHeader } from '@/components/ui';
import { formatDate, formatMoney } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

const SEGMENTS = [
  { value: 'all', label: 'الكل' },
  { value: 'vip', label: 'VIP' },
  { value: 'repeat', label: 'عائد' },
  { value: 'new', label: 'جديد' },
  { value: 'at-risk', label: 'في خطر' },
  { value: 'high-risk', label: 'مخاطر عالية' },
];

export default function CustomersScreen() {
  const { api, status } = useSession();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState('all');

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useInfiniteQuery({
    queryKey: ['customers', q, segment],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (segment !== 'all') params.set('segment', segment);
      params.set('page', String(pageParam));
      params.set('pageSize', '25');
      return api.get<CustomersResponse>(`/api/admin/customers?${params.toString()}`);
    },
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: status === 'authenticated',
  });

  const customers = useMemo(() => (query.data?.pages || []).flatMap((p) => p.customers), [query.data]);
  const summary = query.data?.pages[0]?.summary;
  const total = query.data?.pages[0]?.total ?? 0;

  const header = (
    <View>
      <PageHeader kicker="COMMERCE / 05" title="العملاء" />
      <Field value={search} onChangeText={setSearch} placeholder="ابحث بالاسم أو الهاتف أو البريد" autoCapitalize="none" returnKeyType="search" />
      <View style={styles.chips}>
        {SEGMENTS.map((s) => (
          <Chip key={s.value} label={s.label} active={segment === s.value} onPress={() => setSegment(s.value)} />
        ))}
      </View>
      <Text style={styles.count}>
        {query.isLoading ? '…' : `${total} عميل`}
        {summary ? ` · إجمالي الإنفاق ${formatMoney(summary.totalSpend)}` : ''}
      </Text>
    </View>
  );

  if (query.isLoading) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.pad}>{header}<LoadingBlock /></View>
      </SafeAreaView>
    );
  }
  if (query.isError && customers.length === 0) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.pad}>{header}<ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <FlatList
        data={customers}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()} tintColor={colors.moss} colors={[colors.moss]} />}
        ListEmptyComponent={<EmptyState title="لا يوجد عملاء مطابقون" message="جرّب تغيير البحث أو الشريحة." />}
        renderItem={({ item }) => <CustomerCard customer={item} onPress={() => router.push(`/customers/${item.id}`)} />}
      />
    </SafeAreaView>
  );
}

function CustomerCard({ customer, onPress }: { customer: CustomerRow; onPress: () => void }) {
  const riskLevel = customer.risk?.level || 'LOW';
  return (
    <Card onPress={onPress}>
      <View style={styles.row}>
        <Text style={styles.name} numberOfLines={1}>{customer.name}</Text>
        <Text style={styles.ltv}>{formatMoney(customer.lifetimeValue)}</Text>
      </View>
      <Text style={styles.meta} numberOfLines={1}>
        {customer.phone} · {customer.city || '—'} · {customer.ordersCount} طلب
      </Text>
      <View style={styles.badges}>
        {customer.vip ? <Badge label="VIP" tone="moss" /> : null}
        {customer.isReturning ? <Badge label="عائد" tone="success" /> : null}
        {customer.isNew ? <Badge label="جديد" tone="neutral" /> : null}
        <Badge label={`مخاطر ${riskLevel}`} tone={riskLevel === 'HIGH' ? 'danger' : riskLevel === 'MEDIUM' ? 'warning' : 'neutral'} />
      </View>
      {customer.lastOrderAt ? <Text style={styles.meta}>آخر طلب {formatDate(customer.lastOrderAt)}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bone },
  pad: { padding: spacing(4) },
  listContent: { padding: spacing(4), paddingBottom: spacing(10) },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing(1) },
  count: { fontSize: font.xs, color: colors.grey, marginBottom: spacing(2) },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing(2) },
  name: { fontSize: font.md, fontWeight: '700', color: colors.charcoal, flex: 1 },
  ltv: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
  meta: { fontSize: font.xs, color: colors.muted, marginTop: spacing(1) },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginTop: spacing(2) },
});
