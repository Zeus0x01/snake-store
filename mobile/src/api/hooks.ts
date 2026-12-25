import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';

import type { ApiClient } from '@/api/client';
import { useSession } from '@/auth/AuthProvider';

type QueryOpts = {
  enabled?: boolean;
  staleTime?: number;
  refetchInterval?: number;
  placeholderData?: unknown;
};

/** Thin wrapper around React Query using the authenticated API client. */
export function useApiQuery<T>(key: unknown[], path: string, opts: QueryOpts = {}) {
  const { api, status } = useSession();
  return useQuery<T>({
    queryKey: key,
    queryFn: () => api.get<T>(path),
    enabled: status === 'authenticated' && (opts.enabled ?? true),
    staleTime: opts.staleTime,
    refetchInterval: opts.refetchInterval,
  } as UseQueryOptions<T>);
}

export function useApiMutation<TData, TVars>(fn: (api: ApiClient, vars: TVars) => Promise<TData>, invalidate: unknown[][] = []) {
  const { api } = useSession();
  const qc = useQueryClient();
  return useMutation<TData, Error, TVars>({
    mutationFn: (vars) => fn(api, vars),
    onSuccess: async () => {
      await Promise.all(invalidate.map((key) => qc.invalidateQueries({ queryKey: key })));
    },
  });
}

export function errorMessage(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return 'حدث خطأ غير متوقع';
}
