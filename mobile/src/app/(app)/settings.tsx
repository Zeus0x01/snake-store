import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, StyleSheet, Text, View } from 'react-native';

import { API_URL } from '@/api/config';
import { errorMessage, useApiQuery } from '@/api/hooks';
import type { PushStatusResponse } from '@/api/types';
import { useSession } from '@/auth/AuthProvider';
import { Badge, Button, Card, KeyValue, Notice, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { colors, font, monoFont, spacing } from '@/lib/theme';
import { ensureAndroidChannels } from '@/push/notifications';
import { activatePush, getNotificationPermissionStatus, pushErrorMessage } from '@/push/register';

export default function SettingsScreen() {
  const router = useRouter();
  const { admin, permissions, biometricEnabled, biometricAvailable, enableBiometrics, disableBiometrics, logout, api, status } = useSession();
  const pushQuery = useApiQuery<PushStatusResponse>(['push-status'], '/api/admin/push');
  const [permission, setPermission] = useState<string>('…');
  const [pushBusy, setPushBusy] = useState(false);
  const [float, setFloat] = useState<{ text: string; tone: 'moss' | 'danger' } | null>(null);

  const refreshPermission = useCallback(async () => {
    setPermission(await getNotificationPermissionStatus());
  }, []);

  useEffect(() => {
    refreshPermission().catch(() => undefined);
  }, [refreshPermission, status]);

  const onEnablePush = async () => {
    setPushBusy(true);
    setFloat(null);
    try {
      await ensureAndroidChannels();
      const result = await activatePush(api);
      if (result.ok) {
        setFloat({ text: 'تم تسجيل هذا الجهاز لاستقبال الإشعارات', tone: 'moss' });
        await pushQuery.refetch();
      } else {
        setFloat({ text: pushErrorMessage(result.error), tone: 'danger' });
      }
    } catch (e) {
      setFloat({ text: errorMessage(e), tone: 'danger' });
    } finally {
      await refreshPermission();
      setPushBusy(false);
    }
  };

  const onDisablePush = async () => {
    setPushBusy(true);
    setFloat(null);
    try {
      await api.delete('/api/admin/push/device', { all: true });
      setFloat({ text: 'تم إلغاء تسجيل أجهزة الإشعارات لهذا الحساب', tone: 'moss' });
      await pushQuery.refetch();
    } catch (e) {
      setFloat({ text: errorMessage(e), tone: 'danger' });
    } finally {
      setPushBusy(false);
    }
  };

  const onToggleBiometric = async () => {
    setFloat(null);
    if (biometricEnabled) {
      await disableBiometrics();
      setFloat({ text: 'تم إيقاف قفل البصمة', tone: 'moss' });
      return;
    }
    const result = await enableBiometrics();
    setFloat(result.ok ? { text: 'تم تفعيل قفل البصمة', tone: 'moss' } : { text: result.error || 'تعذّر تفعيل البصمة', tone: 'danger' });
  };

  const confirmLogout = () => {
    Alert.alert('تسجيل الخروج', 'سيتم إلغاء الجلسة على هذا الجهاز وإيقاف إشعاراته.', [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'تسجيل الخروج', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const devices = pushQuery.data?.devices || [];
  const version = Constants.expoConfig?.version || '1.0.0';

  return (
    <Screen refreshing={pushQuery.isRefetching} onRefresh={() => void pushQuery.refetch()}>
      <PageHeader kicker="CONTROL / SETTINGS" title="الإعدادات" />
      <Button label="رجوع" variant="ghost" small onPress={() => router.back()} style={{ alignSelf: 'flex-start', marginBottom: spacing(3) }} />

      {float ? <Notice text={float.text} tone={float.tone === 'danger' ? 'danger' : 'moss'} /> : null}

      <SectionTitle>الحساب</SectionTitle>
      <Card>
        <KeyValue label="الاسم" value={admin?.name || '—'} />
        <KeyValue label="البريد" value={admin?.email || '—'} />
        <KeyValue label="الدور" value={<Badge label={admin?.role || '—'} tone="moss" />} />
        <KeyValue label="عدد الصلاحيات" value={String(permissions.length)} />
      </Card>

      <SectionTitle>الأمان</SectionTitle>
      <Card>
        <Text style={styles.cardTitle}>قفل البصمة</Text>
        <Text style={styles.muted}>
          {biometricAvailable
            ? 'عند التفعيل سيُطلب التحقق بالبصمة عند كل فتح للتطبيق.'
            : 'البصمة غير متاحة أو غير مسجّلة على هذا الجهاز.'}
        </Text>
        <Button
          label={biometricEnabled ? 'إيقاف قفل البصمة' : 'تفعيل قفل البصمة'}
          variant={biometricEnabled ? 'secondary' : 'primary'}
          disabled={!biometricAvailable && !biometricEnabled}
          onPress={() => void onToggleBiometric()}
          style={{ marginTop: spacing(3) }}
        />
      </Card>

      <SectionTitle>الإشعارات</SectionTitle>
      <Card>
        <KeyValue label="إذن الجهاز" value={permission === 'granted' ? 'مسموح' : permission === 'denied' ? 'مرفوض' : permission === 'undetermined' ? 'غير مطلوب بعد' : permission} />
        <KeyValue label="أجهزة مسجّلة" value={String(pushQuery.data?.deviceCount ?? devices.length)} />
        {devices.map((d) => (
          <KeyValue key={d.id} label={d.platform} value={`${d.deviceName || 'جهاز'} · ${formatDateTime(d.lastSeenAt)}`} />
        ))}
        {float ? null : !pushQuery.data ? null : devices.length === 0 ? (
          <Text style={styles.muted}>لم يُسجَّل هذا الجهاز بعد. اضغط «تفعيل الإشعارات» لمنح الإذن وربط الجهاز.</Text>
        ) : null}
        <View style={styles.actions}>
          <Button label="تفعيل الإشعارات على هذا الجهاز" variant="moss" loading={pushBusy} onPress={() => void onEnablePush()} style={{ flex: 1 }} />
          {devices.length > 0 ? <Button label="إلغاء التسجيل" variant="secondary" loading={pushBusy} onPress={() => void onDisablePush()} /> : null}
        </View>
        {permission === 'denied' ? (
          <Button label="فتح إعدادات الجهاز" variant="ghost" small onPress={() => void Linking.openSettings()} style={{ marginTop: spacing(2) }} />
        ) : null}
      </Card>

      <SectionTitle>التطبيق</SectionTitle>
      <Card>
        <KeyValue label="الإصدار" value={version} />
        <KeyValue label="معرّف التطبيق" value={Constants.expoConfig?.android?.package || 'com.snake.admin'} />
        <KeyValue label="الخادم" value={<Text style={styles.server}>{API_URL.replace(/^https?:\/\//, '')}</Text>} />
        <KeyValue label="مشروع Expo" value={Constants.expoConfig?.extra ? 'مضبوط' : 'غير مضبوط'} />
      </Card>

      <Button label="تسجيل الخروج" variant="danger" onPress={confirmLogout} style={{ marginTop: spacing(4) }} />
      <Text style={styles.footer}>SNAKE Admin — تطبيق الإدارة الرسمي</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  muted: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1), lineHeight: 19 },
  actions: { flexDirection: 'row', gap: spacing(3), marginTop: spacing(3) },
  server: { fontSize: font.xs, fontFamily: monoFont, color: colors.charcoal },
  footer: { textAlign: 'center', color: colors.grey, fontSize: font.xs, marginTop: spacing(6) },
});
