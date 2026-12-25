import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import type { MediaUploadResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Button, Chip, Field, Notice } from '@/components/ui';
import type { ProductFormValues } from '@/lib/product-form';
import { colors, font, spacing } from '@/lib/theme';
import { buildUploadFormData, MAX_IMAGE_WIDTH, validateUploadCandidate } from '@/lib/upload';

const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'مسودة' },
  { value: 'ACTIVE', label: 'نشط' },
  { value: 'SCHEDULED', label: 'مجدول' },
  { value: 'ARCHIVED', label: 'مؤرشف' },
];

export function ProductFormFields({
  values,
  setValues,
  errors,
}: {
  values: ProductFormValues;
  setValues: React.Dispatch<React.SetStateAction<ProductFormValues>>;
  errors: Record<string, string>;
}) {
  const { api } = useSession();
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const set = <K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
  };

  const setSize = (index: number, key: 'size' | 'stock' | 'priceOverride', value: string) => {
    setValues((prev) => ({
      ...prev,
      sizes: prev.sizes.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    }));
  };

  const pickAndUpload = async (source: 'camera' | 'library') => {
    setImageError(null);
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          setImageError('تم رفض إذن الكاميرا — فعّله من إعدادات الجهاز');
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setImageError('تم رفض إذن الصور — فعّله من إعدادات الجهاز');
          return;
        }
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const check = validateUploadCandidate({ uri: asset.uri, name: asset.fileName, mimeType: asset.mimeType });
      if (check) {
        setImageError(check);
        return;
      }
      setUploading(true);
      const width = Math.min(asset.width || MAX_IMAGE_WIDTH, MAX_IMAGE_WIDTH);
      const compressed = await ImageManipulator.manipulateAsync(
        asset.uri,
        asset.width && asset.width > MAX_IMAGE_WIDTH ? [{ resize: { width } }] : [],
        { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
      );
      const info = { uri: compressed.uri, name: `product-${Date.now()}.jpg`, mimeType: 'image/jpeg' };
      const form = buildUploadFormData(info, { folder: 'products', alt: values.name || 'product' });
      const res = await api.upload<MediaUploadResponse>('/api/admin/media', form);
      if (res.asset?.url) {
        set('image', res.asset.url);
      } else {
        setImageError('لم يُرجع الخادم رابط الصورة');
      }
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'تعذّر رفع الصورة');
    } finally {
      setUploading(false);
    }
  };

  return (
    <View>
      {imageError ? <Notice text={imageError} tone="danger" /> : null}
      <Field label="اسم المنتج" value={values.name} onChangeText={(v) => set('name', v)} error={errors.name} placeholder="مثال: SNAKE Tee Black" />
      {values.image ? (
        <Image source={{ uri: values.image }} style={styles.preview} resizeMode="cover" />
      ) : (
        <View style={styles.previewEmpty}>
          <Text style={styles.previewText}>لا توجد صورة بعد</Text>
        </View>
      )}
      <View style={styles.imageActions}>
        <Button label={uploading ? 'جاري الرفع…' : 'صورة من الكاميرا'} small variant="secondary" loading={uploading} onPress={() => void pickAndUpload('camera')} style={{ flex: 1 }} />
        <Button label="من المعرض" small variant="secondary" loading={uploading} onPress={() => void pickAndUpload('library')} style={{ flex: 1 }} />
      </View>
      {errors.image ? <Text style={styles.errorText}>{errors.image}</Text> : null}

      <View style={styles.twoCols}>
        <View style={styles.col}>
          <Field label="السعر (EGP)" value={values.price} onChangeText={(v) => set('price', v.replace(/[^\d]/g, ''))} keyboardType="number-pad" error={errors.price} placeholder="0" />
        </View>
        <View style={styles.col}>
          <Field label="سعر المقارنة" value={values.compareAtPrice} onChangeText={(v) => set('compareAtPrice', v.replace(/[^\d]/g, ''))} keyboardType="number-pad" error={errors.compareAtPrice} placeholder="اختياري" />
        </View>
      </View>
      <View style={styles.twoCols}>
        <View style={styles.col}>
          <Field label="التكلفة" value={values.cost} onChangeText={(v) => set('cost', v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" error={errors.cost} placeholder="اختياري" />
        </View>
        <View style={styles.col}>
          <Field label="حد المخزون المنخفض" value={values.lowStockLimit} onChangeText={(v) => set('lowStockLimit', v.replace(/[^\d]/g, ''))} keyboardType="number-pad" error={errors.lowStockLimit} placeholder="اختياري" />
        </View>
      </View>

      <Field label="الوصف" value={values.blurb} onChangeText={(v) => set('blurb', v)} multiline maxLength={2000} placeholder="وصف قصير للمنتج" />

      <Text style={styles.label}>حالة النشر</Text>
      <View style={styles.chips}>
        {STATUS_OPTIONS.map((opt) => (
          <Chip key={opt.value} label={opt.label} active={values.status === opt.value} onPress={() => set('status', opt.value)} />
        ))}
      </View>

      <View style={styles.sizesHeader}>
        <Text style={styles.label}>المقاسات والمخزون</Text>
        <Button label="+ مقاس" small variant="secondary" onPress={() => set('sizes', [...values.sizes, { size: '', stock: '0', priceOverride: '' }])} />
      </View>
      {errors.sizes ? <Text style={styles.errorText}>{errors.sizes}</Text> : null}
      {values.sizes.map((row, index) => (
        <View key={index} style={styles.sizeRow}>
          <View style={{ flex: 1 }}>
            <Field label="المقاس" value={row.size} onChangeText={(v) => setSize(index, 'size', v.toUpperCase())} autoCapitalize="characters" error={errors[`size-${index}`]} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="الكمية" value={row.stock} onChangeText={(v) => setSize(index, 'stock', v.replace(/[^\d]/g, ''))} keyboardType="number-pad" error={errors[`stock-${index}`]} />
          </View>
          <View style={{ flex: 1.2 }}>
            <Field label="سعر خاص" value={row.priceOverride} onChangeText={(v) => setSize(index, 'priceOverride', v.replace(/[^\d]/g, ''))} keyboardType="number-pad" error={errors[`price-${index}`]} placeholder="اختياري" />
          </View>
          {values.sizes.length > 1 ? (
            <Text style={styles.remove} onPress={() => set('sizes', values.sizes.filter((_, i) => i !== index))}>
              حذف
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: font.xs, color: colors.muted, letterSpacing: 0.5, marginBottom: spacing(2), marginTop: spacing(2) },
  preview: { width: '100%', height: 220, borderRadius: 10, backgroundColor: colors.bone, marginBottom: spacing(3) },
  previewEmpty: { width: '100%', height: 120, borderRadius: 10, backgroundColor: colors.bone, alignItems: 'center', justifyContent: 'center', marginBottom: spacing(3), borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  previewText: { color: colors.grey, fontSize: font.sm },
  imageActions: { flexDirection: 'row', gap: spacing(3) },
  errorText: { color: colors.danger, fontSize: font.sm, marginTop: spacing(2) },
  twoCols: { flexDirection: 'row', gap: spacing(3), marginTop: spacing(1) },
  col: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  sizesHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sizeRow: { flexDirection: 'row', gap: spacing(2), alignItems: 'flex-start' },
  remove: { color: colors.danger, fontSize: font.sm, fontWeight: '700', marginTop: spacing(4), paddingHorizontal: spacing(1) },
});
