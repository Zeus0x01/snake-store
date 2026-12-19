import { getCurrentAdmin } from '@/lib/auth';

export const ADMIN_COOKIE = 'snake_admin';

export async function isAdmin() {
  return Boolean(await getCurrentAdmin());
}

export { getCurrentAdmin };
