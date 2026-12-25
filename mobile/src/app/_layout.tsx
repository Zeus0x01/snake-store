import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import * as Notifications from 'expo-notifications';
import { Stack, usePathname, useRouter, Redirect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SessionProvider, useSession } from '@/auth/AuthProvider';
import {
  createResponseDeduper,
  extractNotificationResponseData,
  extractNotificationResponseId,
  notificationToRoute,
} from '@/lib/linking';
import { colors } from '@/lib/theme';
import { configureNotificationHandler, ensureAndroidChannels } from '@/push/notifications';
import { asyncStoragePersister, PERSIST_MAX_AGE, queryClient } from '@/query/client';

configureNotificationHandler();

/** Routes notification taps to the right screen in foreground, background and cold start. */
function useNotificationNavigation(enabled: boolean) {
  const router = useRouter();
  const deduper = useRef(createResponseDeduper()).current;

  useEffect(() => {
    if (!enabled) return;
    const handleResponse = (response: Notifications.NotificationResponse) => {
      const id = extractNotificationResponseId(response);
      if (deduper.isDuplicate(id)) return;
      const data = extractNotificationResponseData(response);
      const route = notificationToRoute(data);
      try {
        router.push(route as never);
      } catch {
        // navigation may not be ready yet — ignore
      }
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    Notifications.getLastNotificationResponseAsync()
      .then((last) => {
        if (last) handleResponse(last);
      })
      .catch(() => undefined);
    return () => subscription.remove();
  }, [enabled, router, deduper]);
}

function RootNavigator() {
  const { status } = useSession();
  const pathname = usePathname();
  useNotificationNavigation(status === 'authenticated');

  useEffect(() => {
    ensureAndroidChannels().catch(() => undefined);
  }, []);

  if (status === 'loading') {
    return (
      <View style={styles.splash}>
        <ActivityIndicator color={colors.moss} size="large" />
      </View>
    );
  }
  if (status === 'unauthenticated' && pathname !== '/login') return <Redirect href="/login" />;
  if (status === 'locked' && pathname !== '/lock') return <Redirect href="/lock" />;
  if (status === 'authenticated' && (pathname === '/login' || pathname === '/lock')) return <Redirect href="/" />;

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bone } }}>
      <Stack.Screen name="(app)" />
      <Stack.Screen name="login" options={{ animation: 'fade' }} />
      <Stack.Screen name="lock" options={{ animation: 'fade' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
          persister: asyncStoragePersister,
          maxAge: PERSIST_MAX_AGE,
          dehydrateOptions: {
            shouldDehydrateQuery: (query) => query.state.status === 'success' && (query.meta as { persist?: boolean } | undefined)?.persist !== false,
          },
        }}
      >
        <SessionProvider>
          <StatusBar style="dark" />
          <RootNavigator />
        </SessionProvider>
      </PersistQueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bone },
});
