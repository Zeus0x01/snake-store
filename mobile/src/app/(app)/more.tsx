import { useRouter } from 'expo-router';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useSession } from '@/auth/AuthProvider';
import { Badge, Card, PageHeader, Screen, SectionTitle } from '@/components/ui';
import { canSeeModule } from '@/lib/navigation';
import { colors, font, monoFont, spacing } from '@/lib/theme';

type ModuleItem = { route: string; kicker: string; title: string; description: string };

const MODULES: ModuleItem[] = [
  { route: '/customers', kicker: 'C-01', title: 'العملاء', description: 'الملفات، الشرائح، القيمة الدائمة والمخاطر' },
  { route: '/finance', kicker: 'B-01', title: 'المالية', description: 'الإيرادات، الأرباح، المصروفات والتدفق النقدي' },
  { route: '/marketing', kicker: 'B-02', title: 'التسويق و Meta Ads', description: 'حالة الاتصال، الصرف، ROAS والتحويلات' },
  { route: '/drops', kicker: 'R-01', title: 'الدروب والإصدارات', description: 'الإطلاق، الإغلاق والأرشفة' },
  { route: '/store-control', kicker: 'X-01', title: 'التحكم في المتجر', description: 'الحالة، الصيانة، الدفع وكلمة المرور' },
  { route: '/automations', kicker: 'B-03', title: 'الأتمتة', description: 'القواعد، سجل التشغيل وإعادة المحاولة' },
  { route: '/operations', kicker: 'O-01', title: 'العمليات والشحن', description: 'المرتجعات، الاستبدالات ومزودو الشحن' },
  { route: '/notifications', kicker: 'X-02', title: 'الإشعارات', description: 'التنبيهات، التفضيلات والاختبار' },
  { route: '/settings', kicker: 'X-03', title: 'الإعدادات', description: 'الحساب، البصمة، الإشعارات والتسجيل' },
];

export default function MoreScreen() {
  const router = useRouter();
  const { admin, permissions, hasPermission, logout } = useSession();
  const visible = MODULES.filter((item) => canSeeModule(item.route.replace('/', ''), permissions));

  return (
    <Screen>
      <PageHeader kicker="CONTROL / MENU" title="المزيد" />
      <Card>
        <Text style={styles.name}>{admin?.name || '—'}</Text>
        <Text style={styles.email}>{admin?.email || ''}</Text>
        <View style={styles.badges}>
          <Badge label={admin?.role || ''} tone="moss" />
          {hasPermission('admin.full') ? <Badge label="وصول كامل" tone="success" /> : null}
        </View>
      </Card>

      <SectionTitle>الأقسام</SectionTitle>
      {visible.map((item) => (
        <Card key={item.route} onPress={() => router.push(item.route as never)}>
          <View style={styles.moduleRow}>
            <Text style={styles.moduleKicker}>{item.kicker}</Text>
            <View style={styles.moduleBody}>
              <Text style={styles.moduleTitle}>{item.title}</Text>
              <Text style={styles.moduleDesc}>{item.description}</Text>
            </View>
            <Text style={styles.arrow}>←</Text>
          </View>
        </Card>
      ))}

      <Card onPress={() => void logout()} style={styles.logout}>
        <Text style={styles.logoutText}>تسجيل الخروج</Text>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: font.lg, fontWeight: '800', color: colors.charcoal },
  email: { fontSize: font.sm, color: colors.muted, marginTop: spacing(1) },
  badges: { flexDirection: 'row', gap: spacing(2), marginTop: spacing(3) },
  moduleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing(3) },
  moduleKicker: { fontFamily: monoFont, fontSize: font.xs, color: colors.moss, width: 44, letterSpacing: 1 },
  moduleBody: { flex: 1 },
  moduleTitle: { fontSize: font.md, fontWeight: '700', color: colors.charcoal },
  moduleDesc: { fontSize: font.xs, color: colors.muted, marginTop: 2, lineHeight: 17 },
  arrow: { fontSize: font.lg, color: colors.grey },
  logout: { marginTop: spacing(5), alignItems: 'center', borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  logoutText: { color: colors.danger, fontWeight: '700', fontSize: font.md },
});
