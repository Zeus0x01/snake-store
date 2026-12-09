import crypto from 'crypto';
import { cookies } from 'next/headers';

export const ADMIN_COOKIE = 'snake_admin';

export function adminToken() {
  return crypto
    .createHash('sha256')
    .update(`${process.env.ADMIN_PASSWORD || ''}::snake::admin`)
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
  const jar = await cookies();
  const value = jar.get(ADMIN_COOKIE)?.value || '';
  const token = adminToken();
  return value.length === token.length && crypto.timingSafeEqual(Buffer.from(value), Buffer.from(token));
}
