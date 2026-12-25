import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { InventoryProduct, InventoryResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, Chip, EmptyState, ErrorState, Field, LoadingBlock, Notice, PageHeader, Screen } from '@/components/ui';
import { colors, font, spacing } from '@/lib/theme';

type EditState = { productId: string; size: string; previous: number; value: string; note: string } | null;

function thresholdFor(product: InventoryProduct) {
  return product.lowStockLimit ?? 3;
}

export default function InventoryScreen() {
  const router = useRouter();
  const { hasPermission } = useSession();
  const query = useApiQuery<InventoryResponse>(['inventory'], '/api/admin/inventory');
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [edit, setEdit] = useState<EditState>(null);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);

  const canEdit = hasPermission('inventory.edit');

  const adjust = useApiMutation(
    (api, vars: { productId: string; size: string; newStock: number; note: string }) =>
      api.patch<{ ok: true; stock: number }>('/api/admin/inventory', { ...vars, reason: 'MANUAL_CORRECTION' }),
    [['inventory'], ['overview'], ['products']],
  );

  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (query.data?.products || [])
      .map((product) => ({
        ...product,
        sizes: product.sizes.filter((s) => {
          const low = s.stock <= thresholdFor(product);
          if (onlyLow && !low) return false;
          if (q && !`${product.name} ${product.sku} ${s.size} ${s.sku}`.toLowerCase().includes(q)) return false;
          return true;
        }),
      }))
      .filter((p) => p.sizes.length > 0);
  }, [query.data, search, onlyLow]);

  const saveEdit = async () => {
    if (!edit) return;
    const next = Number(edit.value);
    setFeedback(null);
    if (!edit.value.trim() || !Number.isFinite(next) || next < 0 || !Number.isInteger(next)) {
      setFeedback({ text: 'أدخل كمية صحيحة (رقم صحيح ≥ 0)', tone: 'danger' });
      return;
    }
    if (next === edit.previous) {
      setFeedback({ text: 'الكمية لم تتغير', tone: 'danger' });
      return;
    }
    try {
      const res = await adjust.mutateAsync({ productId: edit.productId, size: edit.size, newStock: next, note: edit.note.trim() });
      setFeedback({ text: `تم تحديث المخزون إلى ${res.stock} — تم تسجيل الحركة في سجل المخزون`, tone: 'moss' });
      setEdit(null);
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  return (
    <Screen refreshing={query.isRefetching && !adjust.isPending} onRefresh={() => void query.refetch()}>
      <PageHeader
        kicker="COMMERCE / 04"
        title="المخزون"
        right={query.data ? <Badge label={`${query.data.lowStockCount} منخفض`} tone={query.data.lowStockCount > 0 ? 'warning' : 'moss'} /> : undefined}
      />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}
      {!canEdit ? <Notice text="حسابك لا يملك صلاحية تعديل المخزون — العرض للقراءة فقط." tone="warning" /> : null}

      <Field value={search} onChangeText={setSearch} placeholder="ابحث بالمنتج أو SKU أو المقاس" autoCapitalize="none" returnKeyType="search" />
      <View style={styles.chips}>
        <Chip label="الكل" active={!onlyLow} onPress={() => setOnlyLow(false)} />
        <Chip label="المخزون المنخفض فقط" active={onlyLow} onPress={() => setOnlyLow(true)} />
      </View>

      {query.isLoading ? (
        <LoadingBlock />
      ) : query.isError && !query.data ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : products.length === 0 ? (
        <EmptyState title="لا توجد مقاسات مطابقة" message="جرّب تغيير البحث أو الفلتر." />
      ) : (
        products.map((product) => (
          <Card key={product.id}>
            <Text style={styles.productName} onPress={() => router.push(`/products/${product.id}` as never)}>
              {product.name}
            </Text>
            <Text style={styles.sku}>{product.sku} · حد التنبيه {thresholdFor(product)}</Text>
            {product.sizes.map((size) => {
              const low = size.stock <= thresholdFor(product);
              const isEditing = edit?.productId === product.id && edit.size === size.size;
              return (
                <View key={size.size} style={styles.sizeBlock}>
                  <View style={styles.sizeRow}>
                    <View style={styles.sizePill}>
                      <Text style={styles.sizeText}>{size.size}</Text>
                    </View>
                    <Text style={styles.sizeSku} numberOfLines={1}>{size.sku}</Text>
                    <Badge label={size.stock <= 0 ? 'نفد' : `${size.stock} قطعة`} tone={size.stock <= 0 ? 'danger' : low ? 'warning' : 'moss'} />
                    {canEdit ? (
                      <Button
                        label={isEditing ? 'إغلاق' : 'تعديل'}
                        small
                        variant="secondary"
                        onPress={() => setEdit(isEditing ? null : { productId: product.id, size: size.size, previous: size.stock, value: String(size.stock), note: '' })}
                      />
                    ) : null}
                  </View>
                  {isEditing && edit ? (
                    <View style={styles.editBox}>
                      <Field
                        label={`الكمية الجديدة (الحالية ${size.stock})`}
                        value={edit.value}
                        onChangeText={(v) => setEdit({ ...edit, value: v.replace(/[^\d]/g, '') })}
                        keyboardType="number-pad"
                      />
                      <Field label="ملاحظة (اختياري)" value={edit.note} onChangeText={(v) => setEdit({ ...edit, note: v })} placeholder="سبب التعديل" maxLength={200} />
                      <Button label="حفظ المخزون" variant="moss" small loading={adjust.isPending} onPress={() => void saveEdit()} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Card>
        ))
      )}

      {(query.data?.movements || []).length > 0 ? (
        <>
          <Text style={styles.section}>آخر حركات المخزون</Text>
          {(query.data?.movements || []).slice(0, 15).map((m) => (
            <Card key={m.id}>
              <View style={styles.sizeRow}>
                <Text style={styles.movementName} numberOfLines={1}>{m.productName} — {m.size}</Text>
                <Badge label={`${m.delta > 0 ? '+' : ''}${m.delta}`} tone={m.delta > 0 ? 'moss' : 'danger'} />
              </View>
              <Text style={styles.sku}>{m.reason} · {m.previousQty} → {m.newQty} · {m.adminName}{m.note ? ` · ${m.note}` : ''}</Text>
            </Card>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', marginBottom: spacing(2) },
  productName: { fontSize: font.md, fontWeight: '800', color: colors.charcoal },
  sku: { fontSize: font.xs, color: colors.grey, marginTop: 2 },
  sizeBlock: { marginTop: spacing(3), borderTopWidth: 1, borderTopColor: colors.line, paddingTop: spacing(3) },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(2) },
  sizePill: { backgroundColor: colors.charcoal, borderRadius: 6, paddingHorizontal: spacing(2), paddingVertical: 3 },
  sizeText: { color: colors.bone, fontSize: font.xs, fontWeight: '800' },
  sizeSku: { flex: 1, fontSize: font.xs, color: colors.muted },
  editBox: { marginTop: spacing(3), backgroundColor: colors.bone, borderRadius: 8, padding: spacing(3) },
  section: { fontSize: font.sm, fontWeight: '700', color: colors.muted, marginTop: spacing(5), marginBottom: spacing(2) },
  movementName: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal, flex: 1 },
});
