import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';

/**
 * Read-only cache persistence: only successful GET queries are saved to AsyncStorage.
 * Mutations are never persisted, so offline changes can never appear to succeed.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        const status = (error as { status?: number } | null)?.status ?? 0;
        if (status === 401 || status === 403 || status === 404) return false;
        return failureCount < 1;
      },
      gcTime: 1000 * 60 * 60 * 24,
      networkMode: 'online',
    },
    mutations: {
      retry: 0,
      networkMode: 'online',
    },
  },
});

export const asyncStoragePersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: 'snake_admin_query_cache',
  throttleTime: 1000,
});

export const PERSIST_MAX_AGE = 1000 * 60 * 60 * 24;
