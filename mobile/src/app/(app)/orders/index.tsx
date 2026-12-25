import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { errorMessage } from '@/api/hooks';
import type { AdminOrder, OrdersResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Card, Chip, EmptyState, ErrorState, Field, LoadingBlock, PageHeader } from '@/components/ui';
import { formatMoney, orderStatusLabel, orderTone, paymentStatusLabel, timeAgo } from '@/lib/format';
import { buildOrderQuery, ORDER_STATUS_FILTERS } from '@/lib/orders';
import { colors, font, spacing } from '@/lib/theme';

export default function OrdersScreen() {
  const { api, status } = useSession();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useInfiniteQuery({
    queryKey: ['orders', q, statusFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      api.get<OrdersResponse>(`/api/admin/orders?${buildOrderQuery({ q, status: statusFilter, page: pageParam, pageSize: 20 })}`),
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: status === 'authenticated',
  });

  const orders = useMemo(() => (query.data?.pages || []).flatMap((page) => page.orders), [query.data]);
  const total = query.data?.pages[0]?.total ?? 0;
  const loadingMore = query.isFetchingNextPage;

  const header = (
    <View>
      <PageHeader kicker="COMMERCE / 02" title="الطلبات" />
      <Field value={search} onChangeText={setSearch} placeholder="ابحث برقم الطلب أو الاسم أو الهاتف" autoCapitalize="none" returnKeyType="search" />
      <View style={styles.chipsRow}>
        {ORDER_STATUS_FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} active={statusFilter === f.value} onPress={() => setStatusFilter(f.value)} />
        ))}
      </View>
      <Text style={styles.count}>{query.isLoading ? '…' : `${total} طلب`}</Text>
    </View>
  );

  if (query.isLoading) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.pad}>{header}<LoadingBlock /></View>
      </SafeAreaView>
    );
  }
  if (query.isError && orders.length === 0) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.pad}>{header}<ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <FlatList
        data={orders}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => {
          if (query.hasNextPage && !loadingMore) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl refreshing={query.isRefetching && !loadingMore} onRefresh={() => void query.refetch()} tintColor={colors.moss} colors={[colors.moss]} />
        }
        ListEmptyComponent={<EmptyState title="لا توجد طلبات مطابقة" message="جرّب تغيير البحث أو الفلتر." />}
        ListFooterComponent={loadingMore ? <Text style={styles.footer}>جاري تحميل المزيد…</Text> : undefined}
        renderItem={({ item }) => <OrderCard order={item} onPress={() => router.push(`/orders/${item.id}`)} />}
      />
    </SafeAreaView>
  );
}

function OrderCard({ order, onPress }: { order: AdminOrder; onPress: () => void }) {
  return (
    <Card onPress={onPress}>
      <View style={styles.row}>
        <Text style={styles.number}>#{order.number}</Text>
        <Text style={styles.total}>{formatMoney(order.total)}</Text>
      </View>
      <Text style={styles.customer} numberOfLines={1}>
        {order.customerName} · {order.city}
      </Text>
      <View style={styles.badges}>
        <Badge label={orderStatusLabel(order.status)} tone={orderTone(order.status)} />
        <Badge label={paymentStatusLabel(order.paymentStatus)} tone={orderTone(order.paymentStatus)} />
      </View>
      <Text style={styles.meta}>
        {order.items?.length || 0} قطعة · {timeAgo(order.createdAt)}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bone },
  pad: { padding: spacing(4) },
  listContent: { padding: spacing(4), paddingBottom: spacing(10) },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing(1) },
  count: { fontSize: font.xs, color: colors.grey, marginBottom: spacing(2) },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  number: { fontSize: font.lg, fontWeight: '800', color: colors.charcoal },
  total: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  customer: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1) },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginTop: spacing(2) },
  meta: { fontSize: font.xs, color: colors.grey, marginTop: spacing(2) },
  footer: { textAlign: 'center', color: colors.grey, fontSize: font.sm, paddingVertical: spacing(4) },
});
