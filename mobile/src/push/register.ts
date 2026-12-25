import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as Application from 'expo-application';
import { Platform } from 'react-native';

import { EAS_PROJECT_ID } from '@/api/config';
import type { ApiClient } from '@/api/client';
import { ensureAndroidChannels, ORDERS_CHANNEL_ID } from '@/push/notifications';

function getProjectId(): string | null {
  const fromConfig = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  const fromEas = (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
  return fromConfig || fromEas || EAS_PROJECT_ID || null;
}

export type PushTokenResult = { token: string | null; error?: string };

export async function getNotificationPermissionStatus(): Promise<'granted' | 'denied' | 'undetermined'> {
  try {
    const perms = await Notifications.getPermissionsAsync();
    if (perms.granted) return 'granted';
    return perms.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

/** Requests permission and returns an Expo push token. Never throws; returns an error code instead. */
export async function requestAndGetExpoPushToken(): Promise<PushTokenResult> {
  if (!Device.isDevice) return { token: null, error: 'simulator' };
  try {
    await ensureAndroidChannels();
    const current = await Notifications.getPermissionsAsync();
    let granted = current.granted;
    if (!granted && current.canAskAgain) {
      const asked = await Notifications.requestPermissionsAsync();
      granted = asked.granted;
    }
    if (!granted) return { token: null, error: 'permission-denied' };
    const projectId = getProjectId();
    if (!projectId) return { token: null, error: 'missing-project-id' };
    const result = await Notifications.getExpoPushTokenAsync({
      projectId,
      ...(Platform.OS === 'android' ? { channelId: ORDERS_CHANNEL_ID } : {}),
    });
    return { token: result.data || null, error: result.data ? undefined : 'no-token' };
  } catch (error) {
    return { token: null, error: error instanceof Error ? error.message : 'push-token-failed' };
  }
}

export async function registerPushDevice(
  api: ApiClient,
  opts: { token: string; deviceId?: string | null; deviceName?: string | null; appVersion?: string | null },
): Promise<{ ok: boolean; error?: string }> {
  try {
    await api.post('/api/admin/push/device', {
      token: opts.token,
      platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
      deviceId: opts.deviceId || undefined,
      deviceName: opts.deviceName || Device.deviceName || Device.modelName || undefined,
      appVersion: opts.appVersion || Application.nativeApplicationVersion || Constants.expoConfig?.version || undefined,
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'register-failed' };
  }
}

/** Best-effort device unregistration on logout. */
export async function unregisterPushDevice(api: ApiClient, token?: string | null): Promise<void> {
  await api.delete('/api/admin/push/device', token ? { token } : { all: true }).catch(() => undefined);
}

export type ActivatePushResult = { ok: boolean; error?: string; token?: string };

/** Full flow used by Settings and after login: permission -> Expo token -> server device registration. */
export async function activatePush(api: ApiClient): Promise<ActivatePushResult> {
  const { token, error } = await requestAndGetExpoPushToken();
  if (!token) return { ok: false, error: error || 'no-token' };
  const result = await registerPushDevice(api, { token });
  return result.ok ? { ok: true, token } : { ok: false, error: result.error };
}

export function pushErrorMessage(error?: string): string {
  switch (error) {
    case 'simulator':
      return 'الإشعارات تحتاج جهازًا حقيقيًا (المحاكي لا يدعم Expo Push)';
    case 'permission-denied':
      return 'تم رفض إذن الإشعارات — فعّله من إعدادات الجهاز';
    case 'missing-project-id':
      return 'لم يتم ضبط معرّف مشروع Expo — أضف EXPO_PUBLIC_EAS_PROJECT_ID';
    default:
      return error || 'تعذّر تفعيل الإشعارات';
  }
}
