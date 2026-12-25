import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { API_URL } from '@/api/config';
import { useSession } from '@/auth/AuthProvider';
import { Button, Field, Notice } from '@/components/ui';
import { colors, font, monoFont, radius, spacing } from '@/lib/theme';

export default function LoginScreen() {
  const { login } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const emailError = touched && !/^\S+@\S+\.\S+$/.test(email.trim()) ? 'أدخل بريدًا إلكترونيًا صحيحًا' : null;
  const passwordError = touched && password.length < 1 ? 'أدخل كلمة المرور' : null;

  const submit = async () => {
    setTouched(true);
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || !password) return;
    setLoading(true);
    setError(null);
    try {
      await login(email, password);
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.kicker}>SNAKE / ADMIN</Text>
          <Text style={styles.logo}>SNAKE</Text>
          <Text style={styles.tagline}>إدارة المتجر من الموبايل</Text>

          <View style={styles.form}>
            {error ? <Notice text={error} tone="danger" /> : null}
            <Field
              label="البريد الإلكتروني"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              placeholder="name@example.com"
              error={emailError}
              returnKeyType="next"
              editable={!loading}
            />
            <Field
              label="كلمة المرور"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="password"
              textContentType="password"
              placeholder="••••••••"
              error={passwordError}
              returnKeyType="go"
              onSubmitEditing={submit}
              editable={!loading}
            />
            <Button label="تسجيل الدخول" onPress={submit} loading={loading} />
            <Text style={styles.hint}>
              نفس حساب لوحة تحكم SNAKE. البيانات تُحفظ بشكل مشفّر على هذا الجهاز فقط.
            </Text>
            <Text style={styles.server} numberOfLines={1}>
              {API_URL.replace(/^https?:\/\//, '')}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.charcoal },
  flex: { flex: 1 },
  content: { flexGrow: 1, padding: spacing(6), justifyContent: 'center' },
  kicker: { color: colors.moss, fontFamily: monoFont, fontSize: font.xs, letterSpacing: 2, marginBottom: spacing(2) },
  logo: { color: colors.bone, fontSize: 46, fontWeight: '900', letterSpacing: 6 },
  tagline: { color: colors.grey, fontSize: font.md, marginTop: spacing(1), marginBottom: spacing(8) },
  form: { backgroundColor: colors.paper, borderRadius: radius.lg, padding: spacing(5) },
  hint: { color: colors.grey, fontSize: font.xs, marginTop: spacing(4), lineHeight: 18, textAlign: 'center' },
  server: { color: colors.grey, fontSize: font.xs, fontFamily: monoFont, marginTop: spacing(2), textAlign: 'center' },
});
