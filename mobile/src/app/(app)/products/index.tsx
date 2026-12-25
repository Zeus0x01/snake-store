import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { errorMessage } from '@/api/hooks';
import type { AdminProduct, ProductsResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, Chip, EmptyState, ErrorState, Field, LoadingBlock, PageHeader } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

const STATUS_FILTERS = [
  { value: 'ALL', label: 'الكل' },
  { value: 'ACTIVE', label: 'نشط' },
  { value: 'DRAFT', label: 'مسودة' },
  { value: 'SCHEDULED', label: 'مجدول' },
  { value: 'ARCHIVED', label: 'مؤرشف' },
];

function productStock(product: AdminProduct) {
  return (product.sizes || []).reduce((sum, s) => sum + (s.stock || 0), 0);
}

export default function ProductsScreen() {
  const { api, status, hasPermission } = useSession();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  useEffect(() => {
    const timer = setTimeout(() => setQ(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useInfiniteQuery({
    queryKey: ['products', q, statusFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      params.set('page', String(pageParam));
      params.set('pageSize', '20');
      return api.get<ProductsResponse>(`/api/admin/products?${params.toString()}`);
    },
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: status === 'authenticated',
  });

  const products = useMemo(() => (query.data?.pages || []).flatMap((p) => p.products), [query.data]);
  const total = query.data?.pages[0]?.total ?? 0;

  const header = (
    <View>
      <PageHeader
        kicker="COMMERCE / 03"
        title="المنتجات"
        right={hasPermission('products.edit') ? <Button label="+ منتج" small variant="primary" onPress={() => router.push('/products/new')} /> : undefined}
      />
      <Field value={search} onChangeText={setSearch} placeholder="ابحث بالاسم أو SKU أو الكود" autoCapitalize="none" returnKeyType="search" />
      <View style={styles.chipsRow}>
        {STATUS_FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} active={statusFilter === f.value} onPress={() => setStatusFilter(f.value)} />
        ))}
      </View>
      <Text style={styles.count}>{query.isLoading ? '…' : `${total} منتج`}</Text>
    </View>
  );

  if (query.isLoading) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.pad}>{header}<LoadingBlock /></View>
      </SafeAreaView>
    );
  }
  if (query.isError && products.length === 0) {
    return (
      <SafeAreaView edges={['top']} style={styles.safe}>
        <View style={styles.pad}>{header}<ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      <FlatList
        data={products}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()} tintColor={colors.moss} colors={[colors.moss]} />}
        ListEmptyComponent={<EmptyState title="لا توجد منتجات مطابقة" message="جرّب تغيير البحث أو الفلتر." />}
        ListFooterComponent={query.isFetchingNextPage ? <Text style={styles.footer}>جاري تحميل المزيد…</Text> : undefined}
        renderItem={({ item }) => {
          const stock = productStock(item);
          return (
            <Card onPress={() => router.push(`/products/${item.id}`)}>
              <View style={styles.row}>
                {item.image ? <Image source={{ uri: item.image }} style={styles.thumb} resizeMode="cover" /> : <View style={styles.thumbPlaceholder}><Text style={styles.thumbGlyph}>S</Text></View>}
                <View style={styles.body}>
                  <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.meta} numberOfLines={1}>{item.code || item.sku || item.slug}</Text>
                  <View style={styles.badges}>
                    <Badge label={item.status || (item.active ? 'ACTIVE' : 'HIDDEN')} tone={item.active ? 'moss' : 'neutral'} />
                    <Badge label={stock <= 0 ? 'نفد' : `${stock} قطعة`} tone={stock <= 0 ? 'danger' : stock <= 3 ? 'warning' : 'neutral'} />
                  </View>
                </View>
                <Text style={styles.price}>{formatMoney(item.price)}</Text>
              </View>
            </Card>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bone },
  pad: { padding: spacing(4) },
  listContent: { padding: spacing(4), paddingBottom: spacing(10) },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing(1) },
  count: { fontSize: font.xs, color: colors.grey, marginBottom: spacing(2) },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing(3) },
  thumb: { width: 56, height: 70, borderRadius: 6, backgroundColor: colors.bone },
  thumbPlaceholder: { width: 56, height: 70, borderRadius: 6, backgroundColor: colors.bone, alignItems: 'center', justifyContent: 'center' },
  thumbGlyph: { color: colors.grey, fontWeight: '800' },
  body: { flex: 1 },
  name: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  meta: { fontSize: font.xs, color: colors.grey, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(1.5), marginTop: spacing(2) },
  price: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
  footer: { textAlign: 'center', color: colors.grey, fontSize: font.sm, paddingVertical: spacing(4) },
});
