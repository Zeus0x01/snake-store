import { Redirect, Tabs } from 'expo-router';
import React, { useEffect } from 'react';
import { Text, type ColorValue } from 'react-native';

import { useSession } from '@/auth/AuthProvider';
import { canSeeTab, type TabKey } from '@/lib/navigation';
import { colors, font } from '@/lib/theme';
import { activatePush } from '@/push/register';

function TabGlyph({ glyph, color }: { glyph: string; color: ColorValue }) {
  return <Text style={{ color, fontSize: 17, fontWeight: '800', lineHeight: 20 }}>{glyph}</Text>;
}

export default function AppLayout() {
  const { status, permissions, api } = useSession();

  // Best-effort push device registration when the app is already authorized (never blocks UI).
  useEffect(() => {
    if (status !== 'authenticated') return;
    activatePush(api).catch(() => undefined);
  }, [status, api]);

  if (status !== 'authenticated') return <Redirect href="/login" />;

  const hiddenFor = (tab: TabKey) => (canSeeTab(tab, permissions) ? undefined : null);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.charcoal,
        tabBarInactiveTintColor: colors.grey,
        tabBarStyle: { backgroundColor: colors.paper, borderTopColor: colors.line, height: 62, paddingBottom: 8, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: font.xs, fontWeight: '700' },
        sceneStyle: { backgroundColor: colors.bone },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'لوحة', href: hiddenFor('index'), tabBarIcon: ({ color }) => <TabGlyph glyph="⌂" color={color} /> }} />
      <Tabs.Screen name="orders/index" options={{ title: 'الطلبات', href: hiddenFor('orders'), tabBarIcon: ({ color }) => <TabGlyph glyph="▤" color={color} /> }} />
      <Tabs.Screen name="products/index" options={{ title: 'المنتجات', href: hiddenFor('products'), tabBarIcon: ({ color }) => <TabGlyph glyph="◧" color={color} /> }} />
      <Tabs.Screen name="inventory" options={{ title: 'المخزون', href: hiddenFor('inventory'), tabBarIcon: ({ color }) => <TabGlyph glyph="▦" color={color} /> }} />
      <Tabs.Screen name="more" options={{ title: 'المزيد', tabBarIcon: ({ color }) => <TabGlyph glyph="⋯" color={color} /> }} />

      <Tabs.Screen name="orders/[id]" options={{ href: null }} />
      <Tabs.Screen name="products/[id]" options={{ href: null }} />
      <Tabs.Screen name="products/new" options={{ href: null }} />
      <Tabs.Screen name="customers/index" options={{ href: null }} />
      <Tabs.Screen name="customers/[id]" options={{ href: null }} />
      <Tabs.Screen name="finance" options={{ href: null }} />
      <Tabs.Screen name="marketing" options={{ href: null }} />
      <Tabs.Screen name="drops" options={{ href: null }} />
      <Tabs.Screen name="store-control" options={{ href: null }} />
      <Tabs.Screen name="notifications" options={{ href: null }} />
      <Tabs.Screen name="automations" options={{ href: null }} />
      <Tabs.Screen name="operations" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
