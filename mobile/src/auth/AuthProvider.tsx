import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Application from 'expo-application';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { createApiClient, type ApiClient } from '@/api/client';
import { API_URL } from '@/api/config';
import type { AdminInfo, LoginResult, MeResult } from '@/api/types';
import { authenticateBiometric, isBiometricAvailable } from '@/auth/biometrics';
import {
  clearTokens,
  isBiometricEnabled,
  loadTokens,
  saveTokens,
  setBiometricEnabled,
} from '@/auth/storage';
import { queryClient } from '@/query/client';
import type { Tokens } from '@/lib/tokens';

export type AuthStatus = 'loading' | 'unauthenticated' | 'locked' | 'authenticated';

type SessionValue = {
  status: AuthStatus;
  admin: AdminInfo | null;
  permissions: string[];
  api: ApiClient;
  biometricEnabled: boolean;
  biometricAvailable: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  unlockWithBiometrics: () => Promise<boolean>;
  enableBiometrics: () => Promise<{ ok: boolean; error?: string }>;
  disableBiometrics: () => Promise<void>;
  reloadSession: () => Promise<void>;
  hasPermission: (perm: string) => boolean;
};

const PROFILE_KEY = 'snake_admin_profile';

const SessionContext = createContext<SessionValue | null>(null);

function deviceInfo() {
  let deviceId: string | undefined;
  try {
    const androidId = Application.getAndroidId?.();
    if (androidId) deviceId = androidId;
  } catch {
    deviceId = undefined;
  }
  return {
    deviceId,
    deviceName: Device.deviceName || Device.modelName || `${Platform.OS} device`,
    platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
    appVersion: Application.nativeApplicationVersion || Constants.expoConfig?.version || '1.0.0',
  };
}

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [admin, setAdmin] = useState<AdminInfo | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [biometricEnabled, setBioEnabled] = useState(false);
  const [biometricAvailable, setBioAvailable] = useState(false);

  const tokensRef = useRef<Tokens | null>(null);
  const statusRef = useRef<AuthStatus>('loading');
  statusRef.current = status;

  const clearLocalSession = useCallback(() => {
    tokensRef.current = null;
    setAdmin(null);
    setPermissions([]);
    setStatus('unauthenticated');
    queryClient.clear();
    AsyncStorage.removeItem(PROFILE_KEY).catch(() => undefined);
    clearTokens().catch(() => undefined);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        getTokens: async () => tokensRef.current,
        setTokens: async (tokens) => {
          tokensRef.current = tokens;
          if (tokens) await saveTokens(tokens);
          else await clearTokens();
        },
        onAuthLost: () => {
          if (statusRef.current !== 'unauthenticated') clearLocalSession();
        },
      }),
    [clearLocalSession],
  );

  const persistProfile = useCallback((info: AdminInfo, perms: string[]) => {
    AsyncStorage.setItem(PROFILE_KEY, JSON.stringify({ admin: info, permissions: perms })).catch(() => undefined);
  }, []);

  const loadMe = useCallback(async () => {
    const me = await api.get<MeResult>('/api/admin/auth/me');
    setAdmin(me.admin);
    setPermissions(me.permissions || []);
    persistProfile(me.admin, me.permissions || []);
    return me;
  }, [api, persistProfile]);

  // Bootstrap: restore tokens from SecureStore, validate session, apply biometric gate.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const available = await isBiometricAvailable();
      if (!cancelled) setBioAvailable(available);
      const stored = await loadTokens();
      if (cancelled) return;
      if (!stored) {
        setStatus('unauthenticated');
        return;
      }
      tokensRef.current = stored;
      const bio = await isBiometricEnabled();
      if (!cancelled) setBioEnabled(bio && available);
      try {
        await loadMe();
        if (cancelled) return;
        setStatus(bio && available ? 'locked' : 'authenticated');
      } catch (error) {
        const errStatus = (error as { status?: number } | null)?.status ?? 0;
        if (cancelled) return;
        if (errStatus === 401 || errStatus === 403) {
          clearLocalSession();
          return;
        }
        // Network failure: allow read-only cached screens if we have a cached profile.
        try {
          const raw = await AsyncStorage.getItem(PROFILE_KEY);
          const cached = raw ? (JSON.parse(raw) as { admin?: AdminInfo; permissions?: string[] }) : null;
          if (cached?.admin && !cancelled) {
            setAdmin(cached.admin);
            setPermissions(cached.permissions || []);
            setStatus(bio && available ? 'locked' : 'authenticated');
            return;
          }
        } catch {
          // ignore
        }
        if (!cancelled) setStatus('unauthenticated');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [clearLocalSession, loadMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const info = deviceInfo();
      const result = await api.post<LoginResult>('/api/admin/auth/login', {
        email: email.trim(),
        password,
        ...info,
      });
      queryClient.clear();
      tokensRef.current = result.tokens;
      await saveTokens(result.tokens);
      const me = await api.get<MeResult>('/api/admin/auth/me').catch(() => null);
      const perms = me?.permissions || [];
      setAdmin(result.admin);
      setPermissions(perms);
      persistProfile(result.admin, perms);
      setStatus('authenticated');
    },
    [api, persistProfile],
  );

  const logout = useCallback(async () => {
    const current = tokensRef.current;
    try {
      if (current) {
        await api.delete('/api/admin/push/device', { all: true }).catch(() => undefined);
        await api.post('/api/admin/auth/logout', { refreshToken: current.refreshToken, deviceId: deviceInfo().deviceId }).catch(() => undefined);
      }
    } finally {
      await setBiometricEnabled(false).catch(() => undefined);
      setBioEnabled(false);
      clearLocalSession();
    }
  }, [api, clearLocalSession]);

  const unlockWithBiometrics = useCallback(async () => {
    const ok = await authenticateBiometric();
    if (ok) setStatus('authenticated');
    return ok;
  }, []);

  const enableBiometrics = useCallback(async () => {
    const available = await isBiometricAvailable();
    setBioAvailable(available);
    if (!available) return { ok: false, error: 'البصمة غير متاحة على هذا الجهاز' };
    const ok = await authenticateBiometric();
    if (!ok) return { ok: false, error: 'لم يتم التحقق من البصمة' };
    await setBiometricEnabled(true);
    setBioEnabled(true);
    return { ok: true };
  }, []);

  const disableBiometrics = useCallback(async () => {
    await setBiometricEnabled(false);
    setBioEnabled(false);
  }, []);

  const reloadSession = useCallback(async () => {
    if (!tokensRef.current) return;
    try {
      await loadMe();
    } catch {
      // handled by the API client on 401
    }
  }, [loadMe]);

  const hasPermission = useCallback(
    (perm: string) => permissions.includes(perm) || permissions.includes('admin.full') || permissions.includes('*'),
    [permissions],
  );

  const value = useMemo<SessionValue>(
    () => ({
      status,
      admin,
      permissions,
      api,
      biometricEnabled,
      biometricAvailable,
      login,
      logout,
      unlockWithBiometrics,
      enableBiometrics,
      disableBiometrics,
      reloadSession,
      hasPermission,
    }),
    [
      status,
      admin,
      permissions,
      api,
      biometricEnabled,
      biometricAvailable,
      login,
      logout,
      unlockWithBiometrics,
      enableBiometrics,
      disableBiometrics,
      reloadSession,
      hasPermission,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

export { API_URL };
