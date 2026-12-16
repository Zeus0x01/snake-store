import crypto from 'crypto';
import { cookies } from 'next/headers';

export const ADMIN_COOKIE = 'snake_admin';

export function adminToken() {
  const password = process.env.ADMIN_PASSWORD || '';
  if (!password) return '';
  return crypto
    .createHash('sha256')
    .update(`${password}::snake::admin`)
    .digest('hex');
}

export function passwordOk(password: string) {
  const expected = process.env.ADMIN_PASSWORD || '';
  if (!expected) return false;
  const a = Buffer.from(String(password));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isAdmin() {
  const token = adminToken();
  if (!token) return false;
  const jar = await cookies();
  const value = jar.get(ADMIN_COOKIE)?.value || '';
  const a = Buffer.from(value);
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
