import { useRouter } from 'expo-router';
import React, { useState } from 'react';

import { errorMessage, useApiMutation } from '@/api/hooks';
import { ProductFormFields } from '@/components/ProductForm';
import { Button, Card, Notice, PageHeader, Screen } from '@/components/ui';
import { buildProductCreatePayload, emptyProductForm, validateProductForm, type ProductFormValues } from '@/lib/product-form';
import { spacing } from '@/lib/theme';

export default function NewProductScreen() {
  const router = useRouter();
  const [form, setForm] = useState<ProductFormValues>(emptyProductForm());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);

  const create = useApiMutation(
    (api, payload: Record<string, unknown>) => api.post<{ ok: true; product: { id: string } }>('/api/admin/products', payload),
    [['products'], ['overview'], ['inventory']],
  );

  const onSubmit = async () => {
    setFeedback(null);
    const validation = validateProductForm(form);
    setErrors(validation.errors);
    if (!validation.ok) return;
    try {
      const res = await create.mutateAsync(buildProductCreatePayload(form));
      router.replace(`/products/${res.product.id}` as never);
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  return (
    <Screen>
      <PageHeader kicker="PRODUCT / NEW" title="منتج جديد" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}
      <Card>
        <ProductFormFields values={form} setValues={setForm} errors={errors} />
        <Button label="إضافة المنتج" variant="primary" onPress={() => void onSubmit()} loading={create.isPending} style={{ marginTop: spacing(4) }} />
      </Card>
    </Screen>
  );
}
