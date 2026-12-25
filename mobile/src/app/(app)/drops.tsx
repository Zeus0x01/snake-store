import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { DropItem, DropsResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, Chip, EmptyState, ErrorState, KeyValue, LoadingBlock, Notice, PageHeader, Screen } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'مسودة',
  SCHEDULED: 'مجدول',
  LIVE: 'مباشر',
  SOLD_OUT: 'نفد',
  CLOSED: 'مغلق',
  ARCHIVED: 'مؤرشف',
};

const NEXT_STATUSES: Record<string, string[]> = {
  DRAFT: ['SCHEDULED', 'LIVE', 'ARCHIVED'],
  SCHEDULED: ['LIVE', 'DRAFT', 'CLOSED'],
  LIVE: ['SOLD_OUT', 'CLOSED'],
  SOLD_OUT: ['CLOSED'],
  CLOSED: ['ARCHIVED', 'LIVE'],
  ARCHIVED: ['DRAFT'],
};

function statusTone(status: string): 'moss' | 'warning' | 'danger' | 'neutral' | 'success' {
  if (status === 'LIVE') return 'success';
  if (status === 'SCHEDULED') return 'warning';
  if (status === 'SOLD_OUT' || status === 'CLOSED') return 'danger';
  return 'neutral';
}

export default function DropsScreen() {
  const router = useRouter();
  const { hasPermission } = useSession();
  const query = useApiQuery<DropsResponse>(['drops'], '/api/admin/drops');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);
  const canManage = hasPermission('drops.manage');

  const update = useApiMutation((api, vars: { id: string; status: string }) => api.patch('/api/admin/drops', vars), [['drops'], ['overview']]);

  const changeStatus = async (drop: DropItem, status: string) => {
    const execute = async () => {
      setFeedback(null);
      try {
        await update.mutateAsync({ id: drop.id, status });
        setFeedback({ text: `${drop.name}: تم تغيير الحالة إلى ${STATUS_LABELS[status] || status}`, tone: 'moss' });
      } catch (e) {
        setFeedback({ text: errorMessage(e), tone: 'danger' });
      }
    };
    if (status === 'LIVE' || status === 'CLOSED' || status === 'ARCHIVED') {
      Alert.alert('تأكيد', `تغيير حالة الدروب «${drop.name}» إلى ${STATUS_LABELS[status] || status}؟`, [
        { text: 'إلغاء', style: 'cancel' },
        { text: 'تأكيد', onPress: () => void execute() },
      ]);
    } else {
      await execute();
    }
  };

  return (
    <Screen refreshing={query.isRefetching && !update.isPending} onRefresh={() => void query.refetch()}>
      <PageHeader kicker="BRAND / 01" title="الدروب والإصدارات" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}
      {!canManage ? <Notice text="حسابك لا يملك صلاحية إدارة الدروب — العرض للقراءة فقط." tone="warning" /> : null}

      {query.isLoading ? (
        <LoadingBlock />
      ) : query.isError && !query.data ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : (query.data?.drops || []).length === 0 ? (
        <EmptyState title="لا توجد دروب" message="أنشئ الدروب الأول من لوحة الويب." />
      ) : (
        (query.data?.drops || []).map((drop) => {
          const status = (drop.status || 'DRAFT').toUpperCase();
          const next = NEXT_STATUSES[status] || [];
          return (
            <Card key={drop.id}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.kicker}>DROP {String(drop.number ?? '').padStart(2, '0')}</Text>
                  <Text style={styles.name}>{drop.name}</Text>
                </View>
                <Badge label={STATUS_LABELS[status] || status} tone={statusTone(status)} />
              </View>
              {drop.description ? <Text style={styles.desc}>{drop.description}</Text> : null}
              <KeyValue label="الإطلاق" value={formatDateTime(drop.releaseDate)} />
              <KeyValue label="الوصول المبكر" value={formatDateTime(drop.earlyAccessAt)} />
              <KeyValue label="الإغلاق" value={formatDateTime(drop.closeAt)} />
              <KeyValue label="المنتجات" value={String(drop.products?.length || 0)} />
              <KeyValue label="أكواد الوصول" value={String(drop.accessCodeCount ?? 0)} />
              {drop.isCurrent ? <Badge label="الدروب الحالي" tone="moss" /> : null}
              {canManage && next.length > 0 ? (
                <View style={styles.actionsWrap}>
                  <Text style={styles.label}>تغيير الحالة</Text>
                  <View style={styles.chips}>
                    {next.map((option) => (
                      <Chip key={option} label={STATUS_LABELS[option] || option} onPress={() => void changeStatus(drop, option)} />
                    ))}
                  </View>
                </View>
              ) : null}
            </Card>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing(3) },
  kicker: { fontSize: font.xs, color: colors.moss, fontWeight: '700', letterSpacing: 1 },
  name: { fontSize: font.lg, fontWeight: '800', color: colors.charcoal },
  desc: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1), lineHeight: 19 },
  label: { fontSize: font.xs, color: colors.muted, marginTop: spacing(3), marginBottom: spacing(2) },
  actionsWrap: { marginTop: spacing(1) },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
});
