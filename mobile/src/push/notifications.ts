import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const ORDERS_CHANNEL_ID = 'snake_orders';
export const ORDERS_SILENT_CHANNEL_ID = 'snake_orders_silent';

/** Foreground presentation: show banner + list and play sound (server can silence via channel/pref). */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Creates the Android notification channels. Must run before requesting a push token on Android 13+. */
export async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ORDERS_CHANNEL_ID, {
    name: 'طلبات SNAKE',
    description: 'إشعارات الطلبات والدفع والمخزون وإطلاق الدروب',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync(ORDERS_SILENT_CHANNEL_ID, {
    name: 'طلبات SNAKE (بدون صوت)',
    description: 'إشعارات بدون صوت حسب تفضيلات المشرف',
    importance: Notifications.AndroidImportance.DEFAULT,
    sound: null,
    vibrationPattern: [0, 200],
  });
}
