import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';

import { errorMessage, useApiMutation, useApiQuery } from '@/api/hooks';
import type { NotificationsResponse, PreferencesResponse, PushStatusResponse } from '@/api/types';
import { Badge, Button, Card, EmptyState, ErrorState, LoadingBlock, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDateTime, timeAgo } from '@/lib/format';
import { notificationToRoute } from '@/lib/linking';
import { colors, font, spacing } from '@/lib/theme';
import { ensureAndroidChannels } from '@/push/notifications';
import { activatePush, getNotificationPermissionStatus, pushErrorMessage } from '@/push/register';

const SOUND_KEY = '_SOUND';

export default function NotificationsScreen() {
  const router = useRouter();
  const notifications = useApiQuery<NotificationsResponse>(['notifications'], '/api/admin/notifications?limit=50');
  const prefs = useApiQuery<PreferencesResponse>(['notification-prefs'], '/api/admin/notifications/preferences');
  const push = useApiQuery<PushStatusResponse>(['push-status'], '/api/admin/push');
  const [feedback, setFeedback] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);
  const [floatBusy, setFloatBusy] = useState(false);

  const markAllRead = useApiMutation((api) => api.patch('/api/admin/notifications', { all: true }), [['notifications'], ['overview']]);
  const markOneRead = useApiMutation((api, id: string) => api.patch('/api/admin/notifications', { ids: [id] }), [['notifications'], ['overview']]);
  const testPush = useApiMutation((api) => api.post('/api/admin/push', { action: 'test' }), [['notifications']]);
  const setPreference = useApiMutation(
    (api, vars: { eventType: string; enabled?: boolean; sound?: boolean }) => api.patch('/api/admin/notifications/preferences', vars),
    [['notification-prefs']],
  );

  const onTest = async () => {
    setFeedback(null);
    try {
      await testPush.mutateAsync(undefined);
      setFeedback({ text: 'تم إرسال الإشعار التجريبي — تحقق من شريط الإشعارات', tone: 'moss' });
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  const onRegisterDevice = async () => {
    setFloatBusy(true);
    setFeedback(null);
    try {
      await ensureAndroidChannels();
      const status = await getNotificationPermissionStatus();
      void status;
      const result = await activatePush(useSessionApi());
      if (result.ok) {
        setFeedback({ text: 'تم تسجيل الجهاز لاستقبال الإشعارات', tone: 'moss' });
        await push.refetch();
      } else {
        setFeedback({ text: pushErrorMessage(result.error), tone: 'danger' });
      }
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    } finally {
      setFloatBusy(false);
    }
  };

  const togglePref = async (eventType: string, current: boolean) => {
    setFeedback(null);
    try {
      await setPreference.mutateAsync({ eventType, enabled: !current });
    } catch (e) {
      setFeedback({ text: errorMessage(e), tone: 'danger' });
    }
  };

  const unread = notifications.data?.unread || 0;

  return (
    <Screen
      refreshing={notifications.isRefetching || push.isRefetching}
      onRefresh={() => {
        void notifications.refetch();
        void prefs.refetch();
        void push.refetch();
      }}
    >
      <PageHeader
        kicker="CONTROL / NOTIFICATIONS"
        title="الإشعارات"
        right={unread > 0 ? <Button label={`تعليم الكل كمقروء (${unread})`} small variant="secondary" loading={markAllRead.isPending} onPress={() => void markAllRead.mutateAsync(undefined)} /> : undefined}
      />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />
      {feedback ? <Notice text={feedback.text} tone={feedback.tone} /> : null}

      <SectionTitle>جهاز الإشعارات</SectionTitle>
      <Card>
        <Text style={styles.body}>
          الأجهزة المسجّلة لهذا الحساب: {push.data?.deviceCount ?? 0}. الإشعارات تصل عبر Expo Push بدون الحاجة لفتح التطبيق.
        </Text>
        <View style={styles.actions}>
          <Button label="تسجيل هذا الجهاز" variant="moss" small loading={floatBusy} onPress={() => void onRegisterDevice()} style={{ flex: 1 }} />
          <Button label="إرسال إشعار تجريبي" variant="secondary" small loading={testPush.isPending} onPress={() => void onTest()} style={{ flex: 1 }} />
        </View>
        {(push.data?.devices || []).map((d) => (
          <Text key={d.id} style={styles.device}>
            {d.platform} · {d.deviceName || 'جهاز'} · آخر ظهور {formatDateTime(d.lastSeenAt)}
          </Text>
        ))}
      </Card>

      <SectionTitle>التفضيلات</SectionTitle>
      {prefs.isLoading ? (
        <LoadingBlock />
      ) : prefs.isError ? (
        <ErrorState message={errorMessage(prefs.error)} onRetry={() => void prefs.refetch()} />
      ) : prefs.data ? (
        <Card>
          <View style={styles.prefRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.prefLabel}>صوت الإشعارات</Text>
              <Text style={styles.prefDesc}>تشغيل أو كتم صوت الإشعارات على هذا الحساب</Text>
            </View>
            <Switch
              value={prefs.data.soundEnabled}
              onValueChange={(next) => void setPreference.mutateAsync({ eventType: SOUND_KEY, sound: next }).catch((e) => setFeedback({ text: errorMessage(e), tone: 'danger' }))}
              trackColor={{ true: colors.moss, false: colors.line }}
              thumbColor={colors.white}
            />
          </View>
          {(prefs.data.events || []).map((event) => (
            <View key={event.type} style={styles.prefRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.prefLabel}>{event.label}</Text>
                <Text style={styles.prefDesc}>{event.type}</Text>
              </View>
              <Switch
                value={event.enabled}
                onValueChange={() => void togglePref(event.type, event.enabled)}
                trackColor={{ true: colors.moss, false: colors.line }}
                thumbColor={colors.white}
              />
            </View>
          ))}
        </Card>
      ) : null}

      <SectionTitle>سجل الإشعارات</SectionTitle>
      {notifications.isLoading ? (
        <LoadingBlock />
      ) : notifications.isError && !notifications.data ? (
        <ErrorState message={errorMessage(notifications.error)} onRetry={() => void notifications.refetch()} />
      ) : (notifications.data?.notifications || []).length === 0 ? (
        <EmptyState title="لا توجد إشعارات" message="ستظهر هنا الطلبات الجديدة وتنبيهات المخزون والنظام." />
      ) : (
        (notifications.data?.notifications || []).map((n) => (
          <Card
            key={n.id}
            style={!n.read ? styles.unreadCard : undefined}
            onPress={() => {
              if (!n.read) void markOneRead.mutateAsync(n.id).catch(() => undefined);
              const route = notificationToRoute(n.data || { relatedOrderId: n.relatedOrderId, url: n.relatedOrderId ? `/admin/orders/${n.relatedOrderId}` : '' });
              router.push(route as never);
            }}
          >
            <View style={styles.rowBetween}>
              <Text style={styles.title} numberOfLines={1}>{n.title}</Text>
              {!n.read ? <Badge label="جديد" tone="moss" /> : null}
            </View>
            <Text style={styles.body}>{n.body}</Text>
            <Text style={styles.meta}>{n.type} · {timeAgo(n.createdAt)}</Text>
          </Card>
        ))
      )}
    </Screen>
  );
}

import { useSession } from '@/auth/AuthProvider';
function useSessionApi() {
  return useSession().api;
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing(2) },
  title: { fontSize: font.md, fontWeight: '700', color: colors.charcoal, flex: 1 },
  body: { fontSize: font.sm, color: colors.charcoal, marginTop: spacing(1), lineHeight: 19 },
  meta: { fontSize: font.xs, color: colors.grey, marginTop: spacing(2) },
  unreadCard: { borderColor: colors.moss },
  actions: { flexDirection: 'row', gap: spacing(3), marginTop: spacing(3) },
  device: { fontSize: font.xs, color: colors.muted, marginTop: spacing(2) },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(3), paddingVertical: spacing(2.5), borderBottomWidth: 1, borderBottomColor: colors.line },
  prefLabel: { fontSize: font.sm, fontWeight: '700', color: colors.charcoal },
  prefDesc: { fontSize: font.xs, color: colors.grey, marginTop: 2 },
});
