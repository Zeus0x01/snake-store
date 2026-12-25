import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { AutomationRule, AutomationRun, AutomationRunsResponse, AutomationsResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { colors, font, spacing } from '@/lib/theme';

const TRIGGER_LABELS: Record<string, string> = {
  NEW_ORDER_CREATED: 'إنشاء طلب جديد',
  ORDER_DELIVERED: 'تم توصيل الطلب',
  PAYMENT_VERIFIED: 'تأكيد الدفع',
  STOCK_BELOW_THRESHOLD: 'المخزون تحت الحد',
  DROP_LAUNCH_TIME_REACHED: 'إطلاق دروب',
  DISCOUNT_EXPIRED: 'انتهاء صلاحية خصم',
  ORDER_CANCELLED: 'إلغاء طلب',
};

const ACTION_LABELS: Record<string, string> = {
  SEND_ADMIN_NOTIFICATION: 'إشعار للمشرف',
  SEND_CUSTOMER_NOTIFICATION: 'إشعار للعميل',
  UPDATE_STOREFRONT_CONTENT: 'تحديث محتوى المتجر',
  ACTIVATE_DROP: 'تفعيل دروب',
  CLOSE_DROP: 'إغلاق دروب',
  SEND_LOW_STOCK_ALERT: 'تنبيه مخزون منخفض',
  CREATE_INTERNAL_TASK: 'إنشاء مهمة داخلية',
};

export default function AutomationsScreen() {
  const router = useRouter();
  const { hasPermission } = useSession();
  const rulesQuery = useApiQuery<AutomationsResponse>(['automations'], '/api/admin/automations');
  const runsQuery = useApiQuery<AutomationRunsResponse>(['automation-runs'], '/api/admin/automations/runs');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);
  const canManage = hasPermission('automation.manage');

  const toggle = useApiMutation((api, vars: { id: string; enabled: boolean }) => api.patch('/api/admin/automations', vars), [['automations']]);
  const retry = useApiMutation((api, id: string) => api.post(`/api/admin/automations/runs/${id}/retry`), [['automation-runs'], ['automations']]);

  const onToggle = async (rule: AutomationRule) => {
    setFeedback(null);
    try {
      await toggle.mutateAsync({ id: rule.id, enabled: !rule.enabled });
      setFeedback({ text: `${rule.name}: ${rule.enabled ? 'تم إيقاف القاعدة' : 'تم تفعيل القاعدة'}`, tone: 'moss' });
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  const onRetry = async (run: AutomationRun) => {
    setFeedback(null);
    try {
      await retry.mutateAsync(run.id);
      setFeedback({ text: 'تمت إعادة تشغيل القاعدة', tone: 'moss' });
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  return (
    <Screen
      refreshing={rulesQuery.isRefetching || runsQuery.isRefetching}
      onRefresh={() => {
        void rulesQuery.refetch();
        void runsQuery.refetch();
      }}
    >
      <PageHeader kicker="BUSINESS / 03" title="الأتمتة" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}
      {!canManage ? <Notice text="حسابك يملك عرض الأتمتة فقط — التفعيل والإيقاف من صلاحية إدارة الأتمتة." tone="warning" /> : null}

      <SectionTitle>القواعد</SectionTitle>
      {rulesQuery.isLoading ? (
        <LoadingBlock />
      ) : rulesQuery.isError && !rulesQuery.data ? (
        <ErrorState message={errorMessage(rulesQuery.error)} onRetry={() => void rulesQuery.refetch()} />
      ) : (rulesQuery.data?.rules || []).length === 0 ? (
        <EmptyState title="لا توجد قواعد أتمتة" message="أنشئ القواعد من صفحة الأتمتة في لوحة الويب." />
      ) : (
        (rulesQuery.data?.rules || []).map((rule) => (
          <Card key={rule.id}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{rule.name}</Text>
                <Text style={styles.hint}>المُشغّل: {TRIGGER_LABELS[rule.trigger] || rule.trigger}</Text>
              </View>
              <Switch
                value={rule.enabled}
                disabled={!canManage || toggle.isPending}
                onValueChange={() => void onToggle(rule)}
                trackColor={{ true: colors.moss, false: colors.line }}
                thumbColor={colors.white}
              />
            </View>
            {rule.description ? <Text style={styles.desc}>{rule.description}</Text> : null}
            <View style={styles.badges}>
              <Badge label={rule.enabled ? 'مُفعّلة' : 'متوقفة'} tone={rule.enabled ? 'moss' : 'neutral'} />
              {(rule.actions || []).map((action, index) => (
                <Badge key={index} label={ACTION_LABELS[action.type] || action.type} tone="neutral" />
              ))}
            </View>
            {rule.lastRunAt ? <Text style={styles.hint}>آخر تشغيل: {formatDateTime(rule.lastRunAt)}</Text> : null}
          </Card>
        ))
      )}

      <SectionTitle>سجل التشغيل</SectionTitle>
      {runsQuery.isLoading ? (
        <LoadingBlock />
      ) : runsQuery.isError && !runsQuery.data ? (
        <ErrorState message={errorMessage(runsQuery.error)} onRetry={() => void runsQuery.refetch()} />
      ) : (runsQuery.data?.runs || []).length === 0 ? (
        <EmptyState title="لم تُشغَّل أي قاعدة بعد" />
      ) : (
        (runsQuery.data?.runs || []).slice(0, 25).map((run) => {
          const failed = (run.status || '').toUpperCase() === 'FAILED';
          return (
            <Card key={run.id}>
              <View style={styles.rowBetween}>
                <Text style={styles.runTitle} numberOfLines={1}>{run.rule?.name || run.ruleId}</Text>
                <Badge label={run.status} tone={failed ? 'danger' : (run.status || '').toUpperCase() === 'SUCCESS' ? 'moss' : 'warning'} />
              </View>
              <Text style={styles.hint}>{formatDateTime(run.createdAt)} · {run.eventKey}</Text>
              {run.error ? <Text style={styles.error}>{run.error}</Text> : null}
              {failed && canManage ? (
                <Button label="إعادة المحاولة" small variant="secondary" loading={retry.isPending} onPress={() => void onRetry(run)} style={{ marginTop: spacing(2), alignSelf: 'flex-start' }} />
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
  name: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  desc: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1) },
  hint: { fontSize: font.xs, color: colors.grey, marginTop: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing(2), marginTop: spacing(2) },
  runTitle: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal, flex: 1 },
  error: { fontSize: font.xs, color: colors.danger, marginTop: spacing(1) },
});
