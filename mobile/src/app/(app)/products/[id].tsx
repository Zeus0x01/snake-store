import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { AdminProduct, ProductsResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { ProductFormFields } from '@/components/ProductForm';
import { Button, Card, ErrorState, LoadingBlock, Notice, PageHeader, Screen } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { buildProductPatchPayload, validateProductForm, type ProductFormValues } from '@/lib/product-form';
import { colors, font, spacing } from '@/lib/theme';

function toForm(product: AdminProduct): ProductFormValues {
  return {
    name: product.name,
    price: String(product.price ?? 0),
    compareAtPrice: product.compareAtPrice != null ? String(product.compareAtPrice) : '',
    cost: product.cost != null ? String(product.cost) : '',
    blurb: product.blurb || '',
    status: product.status || (product.active ? 'ACTIVE' : 'ARCHIVED'),
    lowStockLimit: product.lowStockLimit != null ? String(product.lowStockLimit) : '',
    image: product.image || '',
    sizes: (product.sizes || []).map((s) => ({
      size: s.size,
      stock: String(s.stock ?? 0),
      priceOverride: s.priceOverride != null ? String(s.priceOverride) : '',
    })),
  };
}

export default function EditProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { permissions, hasPermission } = useSession();
  const productId = String(id || '');
  const [form, setForm] = useState<ProductFormValues | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);

  // Reuses the list endpoint's product shape (the list is filtered by id client-side via search).
  const query = useApiQuery<ProductsResponse>(['products', 'detail', productId], `/api/admin/products?q=&page=1&pageSize=100`, {
    enabled: !!productId,
  });
  const product = useMemo(() => query.data?.products.find((p) => p.id === productId) || null, [query.data, productId]);

  const canEdit = hasPermission('products.edit') || permissions.includes('admin.full');

  useEffect(() => {
    if (product && !form) setForm(toForm(product));
  }, [product, form]);

  const save = useApiMutation(
    (api, payload: Record<string, unknown>) => api.patch('/api/admin/products', { id: productId, ...payload }),
    [['products'], ['overview'], ['inventory']],
  );

  const onSubmit = async () => {
    if (!form || !product) return;
    setFeedback(null);
    const validation = validateProductForm(form);
    setErrors(validation.errors);
    if (!validation.ok) return;
    const payload = buildProductPatchPayload(form, product);
    if (Object.keys(payload).length === 0) {
      setFeedback({ text: 'لا توجد تعديلات للحفظ', tone: 'danger' });
      return;
    }
    try {
      await save.mutateAsync(payload);
      setFeedback({ text: 'تم حفظ المنتج — التغييرات ظاهرة الآن في المتجر ولوحة الويب', tone: 'moss' });
      await query.refetch();
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  if (query.isLoading) {
    return (
      <Screen>
        <PageHeader kicker="PRODUCT" title="تعديل المنتج" />
        <LoadingBlock />
      </Screen>
    );
  }
  if (query.isError || !product || !form) {
    return (
      <Screen>
        <PageHeader kicker="PRODUCT" title="تعديل المنتج" />
        <ErrorState message={errorMessage(query.error) || 'المنتج غير موجود'} onRetry={() => void query.refetch()} />
        <Button label="رجوع" variant="ghost" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen>
      <PageHeader kicker={`PRODUCT / ${product.code || product.sku || 'EDIT'}`} title={product.name} />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}
      {!canEdit ? <Notice text="حسابك لا يملك صلاحية تعديل المنتجات — العرض للقراءة فقط." tone="warning" /> : null}

      <Card>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>المعرّف</Text>
          <Text style={styles.metaValue} numberOfLines={1}>{product.id}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>السعر الحالي</Text>
          <Text style={styles.metaValue}>{formatMoney(product.price)}</Text>
        </View>
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>إجمالي المخزون</Text>
          <Text style={styles.metaValue}>{product.sizes.reduce((sum, s) => sum + s.stock, 0)}</Text>
        </View>
      </Card>

      <Card>
        <ProductFormFields values={form} setValues={setForm as React.Dispatch<React.SetStateAction<ProductFormValues>>} errors={errors} />
        {canEdit ? (
          <Button label="حفظ التعديلات" onPress={() => void onSubmit()} loading={save.isPending} style={{ marginTop: spacing(4) }} />
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing(1.5), gap: spacing(3) },
  metaLabel: { fontSize: font.sm, color: colors.grey },
  metaValue: { fontSize: font.sm, color: colors.charcoal, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
