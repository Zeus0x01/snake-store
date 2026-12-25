import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSession } from '@/auth/AuthProvider';
import { Button, Notice } from '@/components/ui';
import { colors, font, monoFont, spacing } from '@/lib/theme';

export default function LockScreen() {
  const { admin, unlockWithBiometrics, logout } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tryUnlock = async () => {
    setError(null);
    setBusy(true);
    try {
      const ok = await unlockWithBiometrics();
      if (!ok) setError('لم يتم التحقق من البصمة — حاول مرة أخرى');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    tryUnlock().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.content}>
        <Text style={styles.kicker}>SNAKE / LOCKED</Text>
        <Text style={styles.title}>الجلسة مقفلة</Text>
        <Text style={styles.subtitle}>{admin?.name ? `مرحبًا ${admin.name}` : 'افتح التطبيق للوصول إلى لوحة التحكم'}</Text>
        {error ? <Notice text={error} tone="danger" /> : null}
        <Button label="فتح بالبصمة" onPress={tryUnlock} loading={busy} variant="moss" style={{ marginTop: spacing(4) }} />
        <Button label="تسجيل الخروج" onPress={() => void logout()} variant="ghost" style={{ marginTop: spacing(2) }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bone },
  content: { flex: 1, justifyContent: 'center', padding: spacing(6) },
  kicker: { color: colors.moss, fontFamily: monoFont, fontSize: font.xs, letterSpacing: 2, marginBottom: spacing(2) },
  title: { color: colors.charcoal, fontSize: font.xxl, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: font.md, marginTop: spacing(2), marginBottom: spacing(4) },
});
