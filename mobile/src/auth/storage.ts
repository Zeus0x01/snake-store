import * as SecureStore from 'expo-secure-store';
import { parseTokens, type Tokens } from '@/lib/tokens';

const TOKENS_KEY = 'snake_admin_tokens';
const BIOMETRIC_KEY = 'snake_admin_biometric_enabled';

export type { Tokens };

export async function saveTokens(tokens: Tokens): Promise<void> {
  await SecureStore.setItemAsync(TOKENS_KEY, JSON.stringify(tokens));
}

export async function loadTokens(): Promise<Tokens | null> {
  try {
    const raw = await SecureStore.getItemAsync(TOKENS_KEY);
    if (!raw) return null;
    return parseTokens(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function clearTokens(): Promise<void> {
  await SecureStore.deleteItemAsync(TOKENS_KEY).catch(() => undefined);
}

export async function isBiometricEnabled(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(BIOMETRIC_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function setBiometricEnabled(enabled: boolean): Promise<void> {
  if (enabled) await SecureStore.setItemAsync(BIOMETRIC_KEY, '1');
  else await SecureStore.deleteItemAsync(BIOMETRIC_KEY).catch(() => undefined);
}
