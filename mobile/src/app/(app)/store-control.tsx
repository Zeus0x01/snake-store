import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { StoreControlResponse, StoreControlState } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, Chip, ErrorState, Field, KeyValue, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

const MODES: { value: string; label: string; description: string }[] = [
  { value: 'ONLINE', label: 'متجر يعمل', description: 'الواجهة والدفع متاحان' },
  { value: 'OFFLINE', label: 'متجر مغلق', description: 'الواجهة تعرض صفحة الإغلاق' },
  { value: 'MAINTENANCE', label: 'صيانة', description: 'صفحة صيانة مخصصة للزوار' },
  { value: 'COMING_SOON', label: 'قريبًا', description: 'صفحة إطلاق قادم' },
  { value: 'PASSWORD_PROTECTED', label: 'محمي بكلمة مرور', description: 'الوصول بكلمة مرور للمتجر' },
  { value: 'EMERGENCY', label: 'إيقاف طارئ', description: 'إيقاف فوري كامل للمتجر' },
];

function modeLabel(mode: string) {
  return MODES.find((m) => m.value === mode)?.label || mode;
}

function modeTone(mode: string): 'moss' | 'warning' | 'danger' | 'neutral' {
  if (mode === 'ONLINE') return 'moss';
  if (mode === 'MAINTENANCE' || mode === 'COMING_SOON' || mode === 'PASSWORD_PROTECTED') return 'warning';
  if (mode === 'OFFLINE' || mode === 'EMERGENCY') return 'danger';
  return 'neutral';
}

export default function StoreControlScreen() {
  const router = useRouter();
  const { hasPermission } = useSession();
  const query = useApiQuery<StoreControlResponse>(['store-control'], '/api/admin/store-control');
  const control = query.data?.control;
  const canManage = hasPermission('store.control');

  const [password, setPassword] = useState('');
  const [texts, setTexts] = useState<Partial<StoreControlState>>({});
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);

  useEffect(() => {
    if (!control) return;
    setTexts({
      maintenanceTitle: control.maintenanceTitle || '',
      maintenanceMessage: control.maintenanceMessage || '',
      comingSoonTitle: control.comingSoonTitle || '',
      comingSoonMessage: control.comingSoonMessage || '',
      emergencyTitle: control.emergencyTitle || '',
      emergencyMessage: control.emergencyMessage || '',
    });
  }, [control?.updatedAt]);

  const update = useApiMutation((api, patch: Record<string, unknown>) => api.patch<StoreControlResponse>('/api/admin/store-control', { action: 'update', patch }), [['store-control'], ['overview']]);

  const apply = async (patch: Record<string, unknown>, text: string, confirmText?: string) => {
    const execute = async () => {
      setFeedback(null);
      try {
        await update.mutateAsync(patch);
        setFeedback({ text, tone: 'moss' });
        await query.refetch();
      } catch (e) {
        setFeedback({ text: errorMessage(e), tone: 'danger' });
      }
    };
    if (confirmText) {
      Alert.alert('تأكيد', confirmText, [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'تأكيد', onPress: () => void execute() },
      ]);
    } else {
      await execute();
    }
  };

  const onSelectMode = (mode: string) => {
    if (!canManage || !control || mode === control.mode) return;
    if (mode === 'PASSWORD_PROTECTED' && !control.hasPassword) {
      setFeedback({ text: 'عيّن كلمة مرور للمتجر أولًا ثم فعّل الوضع المحمي', tone: 'danger' });
      return;
    }
    const dangerous = mode === 'OFFLINE' || mode === 'EMERGENCY';
    void apply(
      { mode },
      `تم تغيير حالة المتجر إلى: ${modeLabel(mode)}`,
      dangerous ? `سيتم إيقاف المتجر فورًا (${modeLabel(mode)}). المشرفون يظلون قادرين على الوصول للوحة التحكم. متابعة؟` : undefined,
    );
  };

  const savePassword = async () => {
    if (password.trim().length < 6) {
      setFeedback({ text: 'كلمة مرور المتجر يجب أن تكون 6 أحرف على الأقل', tone: 'danger' });
      return;
    }
    await apply({ password: password.trim() }, 'تم تعيين كلمة مرور المتجر');
    setPassword('');
  };

  const saveTexts = async () => {
    const patch: Record<string, unknown> = {};
    if (!control) return;
    const keys: (keyof StoreControlState)[] = ['maintenanceTitle', 'maintenanceMessage', 'comingSoonTitle', 'comingSoonMessage', 'emergencyTitle', 'emergencyMessage'];
    for (const key of keys) {
      if ((texts[key] ?? '') !== ((control[key] as string | null) ?? '')) patch[key as string] = (texts[key] as string) || null;
    }
    if (Object.keys(patch).length === 0) {
      setFeedback({ text: 'لا توجد تعديلات للنصوص', tone: 'danger' });
      return;
    }
    await apply(patch, 'تم حفظ نصوص صفحات المتجر');
  };

  return (
    <Screen refreshing={query.isRefetching && !update.isPending} onRefresh={() => void query.refetch()}>
      <PageHeader kicker="CONTROL / 01" title="التحكم في المتجر" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}
      {!canManage ? <Notice text="حسابك لا يملك صلاحية التحكم في المتجر — العرض للقراءة فقط." tone="warning" /> : null}

      {query.isLoading && !control ? (
        <LoadingBlock />
      ) : query.isError && !control ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : control ? (
        <>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>الحالة الحالية</Text>
              <Badge label={modeLabel(control.mode)} tone={modeTone(control.mode)} />
            </View>
            <KeyValue label="آخر تحديث" value={formatDateTime(control.updatedAt || null)} />
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>السماح بالدفع (Checkout)</Text>
                <Text style={styles.hint}>إيقافه لا يخفي المنتجات ولا يمنع التصفح.</Text>
              </View>
              <Switch
                value={!!control.checkoutEnabled}
                disabled={!canManage || update.isPending}
                onValueChange={(next) => void apply({ checkoutEnabled: next }, next ? 'تم تفعيل الدفع' : 'تم إيقاف الدفع مع استمرار تصفح المتجر')}
                trackColor={{ true: colors.moss, false: colors.line }}
                thumbColor={colors.white}
              />
            </View>
          </Card>

          <SectionTitle>حالة المتجر</SectionTitle>
          {MODES.map((mode) => (
            <Card
              key={mode.value}
              onPress={canManage ? () => onSelectMode(mode.value) : undefined}
              style={mode.value === control.mode ? styles.modeActive : undefined}
            >
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modeLabel}>{mode.label}</Text>
                  <Text style={styles.hint}>{mode.description}</Text>
                </View>
                {mode.value === control.mode ? <Badge label="الحالية" tone="moss" /> : null}
              </View>
            </Card>
          ))}

          <SectionTitle>كلمة مرور المتجر</SectionTitle>
          <Card>
            <Text style={styles.hint}>{control.hasPassword ? 'المتجر لديه كلمة مرور محفوظة.' : 'لا توجد كلمة مرور للمتجر.'}</Text>
            {canManage ? (
              <>
                <Field label="كلمة مرور جديدة (6 أحرف على الأقل)" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" editable={!update.isPending} />
                <View style={styles.actionsRow}>
                  <Button label="تعيين كلمة المرور" small variant="primary" loading={update.isPending} disabled={!password.trim()} onPress={() => void savePassword()} style={{ flex: 1 }} />
                  {control.hasPassword ? (
                    <Button
                      label="مسح كلمة المرور"
                      small
                      variant="secondary"
                      loading={update.isPending}
                      onPress={() => void apply({ clearPassword: true }, 'تم مسح كلمة مرور المتجر', 'مسح كلمة مرور المتجر؟ لو كان المتجر محميًا فسيتحول إلى مغلق.')}
                      style={{ flex: 1 }}
                    />
                  ) : null}
                </View>
              </>
            ) : null}
          </Card>

          <SectionTitle>نصوص الصفحات المخصصة</SectionTitle>
          <Card>
            <Field label="عنوان الصيانة" value={texts.maintenanceTitle || ''} onChangeText={(v) => setTexts((p) => ({ ...p, maintenanceTitle: v }))} editable={canManage} maxLength={120} />
            <Field label="رسالة الصيانة" value={texts.maintenanceMessage || ''} onChangeText={(v) => setTexts((p) => ({ ...p, maintenanceMessage: v }))} editable={canManage} multiline maxLength={500} />
            <Field label="عنوان «قريبًا»" value={texts.comingSoonTitle || ''} onChangeText={(v) => setTexts((p) => ({ ...p, comingSoonTitle: v }))} editable={canManage} maxLength={120} />
            <Field label="رسالة «قريبًا»" value={texts.comingSoonMessage || ''} onChangeText={(v) => setTexts((p) => ({ ...p, comingSoonMessage: v }))} editable={canManage} multiline maxLength={500} />
            <Field label="عنوان الإيقاف الطارئ" value={texts.emergencyTitle || ''} onChangeText={(v) => setTexts((p) => ({ ...p, emergencyTitle: v }))} editable={canManage} maxLength={120} />
            <Field label="رسالة الإيقاف الطارئ" value={texts.emergencyMessage || ''} onChangeText={(v) => setTexts((p) => ({ ...p, emergencyMessage: v }))} editable={canManage} multiline maxLength={500} />
            {canManage ? <Button label="حفظ النصوص" variant="primary" loading={update.isPending} onPress={() => void saveTexts()} /> : null}
          </Card>
          <Text style={styles.hint}>جدولة تغيير حالة المتجر متاحة من لوحة الويب (Launch Scheduler).</Text>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing(3) },
  cardTitle: { fontSize: font.md, fontWeight: '800', color: colors.charcoal },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(3), marginTop: spacing(3) },
  switchLabel: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
  hint: { fontSize: font.xs, color: colors.grey, marginTop: 2, lineHeight: 17 },
  modeLabel: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  modeActive: { borderColor: colors.moss, borderWidth: 1.5 },
  actionsRow: { flexDirection: 'row', gap: spacing(3), marginTop: spacing(2) },
});
