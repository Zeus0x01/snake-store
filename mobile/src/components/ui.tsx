import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, font, monoFont, radius, spacing } from '@/lib/theme';

export function Screen({
  children,
  scroll = true,
  refreshing = false,
  onRefresh,
  contentStyle,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const refresh = onRefresh ? (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.moss} colors={[colors.moss]} progressBackgroundColor={colors.paper} />
  ) : undefined;
  return (
    <SafeAreaView edges={['top']} style={styles.safe}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.scrollContent, contentStyle]}
          keyboardShouldPersistTaps="handled"
          refreshControl={refresh}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={styles.flex}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function PageHeader({ kicker, title, right }: { kicker: string; title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text style={styles.kicker}>{kicker}</Text>
        <Text style={styles.title}>{title}</Text>
      </View>
      {right ? <View style={styles.headerRight}>{right}</View> : null}
    </View>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.sectionTitleRow}>
      <Text style={styles.sectionTitle}>{children}</Text>
      {right}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
}) {
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, style, pressed && styles.cardPressed]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  small = false,
  style,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'moss';
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const isDisabled = disabled || loading;
  const tone =
    variant === 'primary'
      ? styles.btnPrimary
      : variant === 'moss'
        ? styles.btnMoss
        : variant === 'danger'
          ? styles.btnDanger
          : variant === 'ghost'
            ? styles.btnGhost
            : styles.btnSecondary;
  const textTone =
    variant === 'primary' || variant === 'moss' || variant === 'danger'
      ? styles.btnTextLight
      : variant === 'ghost'
        ? styles.btnTextGhost
        : styles.btnTextDark;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled }}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        tone,
        isDisabled && styles.btnDisabled,
        pressed && !isDisabled && styles.cardPressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variant === 'primary' || variant === 'moss' || variant === 'danger' ? colors.white : colors.charcoal} />
      ) : (
        <Text style={[styles.btnText, small && styles.btnTextSmall, textTone]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  error,
  hint,
  ...props
}: TextInputProps & { label?: string; error?: string | null; hint?: string }) {
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.grey}
        style={[styles.input, error ? styles.inputError : null, props.multiline && styles.inputMultiline]}
        {...props}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
      {!error && hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: 'moss' | 'warning' | 'danger' | 'neutral' | 'success' }) {
  const bg =
    tone === 'moss' || tone === 'success'
      ? colors.mossSoft
      : tone === 'warning'
        ? colors.warningSoft
        : tone === 'danger'
          ? colors.dangerSoft
          : colors.bone;
  const fg =
    tone === 'moss' || tone === 'success'
      ? colors.moss
      : tone === 'warning'
        ? colors.warning
        : tone === 'danger'
          ? colors.danger
          : colors.muted;
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && { opacity: 0.75 }]}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function KeyValue({ label, value, valueStyle }: { label: string; value: React.ReactNode; valueStyle?: object }) {
  return (
    <View style={styles.kvRow}>
      <Text style={styles.kvLabel}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number' ? (
        <Text style={[styles.kvValue, valueStyle]} numberOfLines={2}>
          {value}
        </Text>
      ) : (
        <View style={styles.kvNode}>{value}</View>
      )}
    </View>
  );
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function Skeleton({ height = 16, width = '100%', style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const opacity = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.75, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.35, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[{ height, width, backgroundColor: colors.line, borderRadius: radius.sm, opacity }, style]} />;
}

export function LoadingBlock({ label = 'جاري التحميل…' }: { label?: string }) {
  return (
    <View style={styles.centerBlock}>
      <ActivityIndicator color={colors.moss} />
      <Text style={styles.mutedText}>{label}</Text>
    </View>
  );
}

export function EmptyState({ title, message, actionLabel, onAction }: { title: string; message?: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={styles.stateBlock}>
      <Text style={styles.stateGlyph}>—</Text>
      <Text style={styles.stateTitle}>{title}</Text>
      {message ? <Text style={styles.stateMessage}>{message}</Text> : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} variant="secondary" small style={{ marginTop: spacing(3) }} /> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.stateBlock}>
      <Text style={[styles.stateGlyph, { color: colors.danger }]}>!</Text>
      <Text style={styles.stateTitle}>تعذّر تحميل البيانات</Text>
      <Text style={styles.stateMessage}>{message}</Text>
      {onRetry ? <Button label="إعادة المحاولة" onPress={onRetry} variant="secondary" small style={{ marginTop: spacing(3) }} /> : null}
    </View>
  );
}

export function Notice({ text, tone = 'moss' }: { text: string; tone?: 'moss' | 'warning' | 'danger' }) {
  const bg = tone === 'danger' ? colors.dangerSoft : tone === 'warning' ? colors.warningSoft : colors.mossSoft;
  const fg = tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.moss;
  return (
    <View style={[styles.notice, { backgroundColor: bg }]}>
      <Text style={[styles.noticeText, { color: fg }]}>{text}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bone },
  flex: { flex: 1 },
  scrollContent: { padding: spacing(4), paddingBottom: spacing(10) },
  header: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: spacing(4), gap: spacing(3) },
  headerRight: { alignItems: 'flex-end' },
  kicker: { fontFamily: monoFont, fontSize: font.xs, letterSpacing: 1.5, color: colors.moss, marginBottom: spacing(1) },
  title: { fontSize: font.xxl, fontWeight: '800', color: colors.charcoal, letterSpacing: -0.5 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing(5), marginBottom: spacing(2) },
  sectionTitle: { fontSize: font.sm, fontWeight: '700', color: colors.muted, letterSpacing: 0.5 },
  card: { backgroundColor: colors.paper, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: spacing(4), marginBottom: spacing(3) },
  cardPressed: { opacity: 0.78 },
  btn: { minHeight: 46, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing(4), flexDirection: 'row' },
  btnSmall: { minHeight: 36, paddingHorizontal: spacing(3), borderRadius: radius.sm },
  btnPrimary: { backgroundColor: colors.charcoal },
  btnMoss: { backgroundColor: colors.moss },
  btnDanger: { backgroundColor: colors.danger },
  btnGhost: { backgroundColor: 'transparent' },
  btnSecondary: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line },
  btnDisabled: { opacity: 0.45 },
  btnText: { fontSize: font.md, fontWeight: '700' },
  btnTextSmall: { fontSize: font.sm },
  btnTextLight: { color: colors.white },
  btnTextDark: { color: colors.charcoal },
  btnTextGhost: { color: colors.muted },
  field: { marginBottom: spacing(3) },
  fieldLabel: { fontSize: font.xs, fontFamily: monoFont, letterSpacing: 1, color: colors.muted, marginBottom: spacing(1.5) },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.md,
    backgroundColor: colors.white,
    paddingHorizontal: spacing(3),
    paddingVertical: spacing(2),
    fontSize: font.md,
    color: colors.charcoal,
  },
  inputError: { borderColor: colors.danger },
  inputMultiline: { minHeight: 88, textAlignVertical: 'top' },
  fieldError: { color: colors.danger, fontSize: font.sm, marginTop: spacing(1) },
  fieldHint: { color: colors.grey, fontSize: font.xs, marginTop: spacing(1) },
  badge: { paddingHorizontal: spacing(2), paddingVertical: 3, borderRadius: radius.pill, alignSelf: 'flex-start', maxWidth: '100%' },
  badgeText: { fontSize: font.xs, fontWeight: '700' },
  chip: { paddingHorizontal: spacing(3), paddingVertical: spacing(2), borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.paper, marginRight: spacing(2), marginBottom: spacing(2) },
  chipActive: { backgroundColor: colors.charcoal, borderColor: colors.charcoal },
  chipText: { fontSize: font.sm, color: colors.muted, fontWeight: '600' },
  chipTextActive: { color: colors.bone },
  kvRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: spacing(1.5), gap: spacing(3) },
  kvLabel: { width: 108, fontSize: font.sm, color: colors.grey },
  kvValue: { flex: 1, fontSize: font.sm, color: colors.charcoal, fontWeight: '600', textAlign: 'right' },
  kvNode: { flex: 1, alignItems: 'flex-end' },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: spacing(3) },
  centerBlock: { alignItems: 'center', paddingVertical: spacing(8), gap: spacing(2) },
  mutedText: { color: colors.muted, fontSize: font.sm },
  stateBlock: { alignItems: 'center', paddingVertical: spacing(10), paddingHorizontal: spacing(6) },
  stateGlyph: { fontSize: 34, color: colors.grey, marginBottom: spacing(2) },
  stateTitle: { fontSize: font.lg, fontWeight: '700', color: colors.charcoal, textAlign: 'center' },
  stateMessage: { fontSize: font.sm, color: colors.muted, textAlign: 'center', marginTop: spacing(1.5), lineHeight: 20 },
  notice: { borderRadius: radius.md, padding: spacing(3), marginBottom: spacing(3) },
  noticeText: { fontSize: font.sm, lineHeight: 20, fontWeight: '600' },
});
