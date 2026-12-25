// Audit helper: when the store is in PASSWORD_PROTECTED mode, mint the same
// access cookie the app issues, so read-only visual audits can run locally.
// Reads .env + StoreControl.accessVersion; prints nothing secret.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { PrismaClient } from '@prisma/client';

function readEnv() {
  const env = {};
  if (!fs.existsSync('.env')) return env;
  for (const line of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
  return env;
}

export async function getAccessCookie(baseUrl) {
  const env = { ...readEnv(), ...process.env };
  const prisma = new PrismaClient({ datasources: { db: { url: env.DATABASE_URL } } });
  try {
    const control = await prisma.storeControl.findUnique({ where: { id: 'primary' } });
    if (!control || control.mode !== 'PASSWORD_PROTECTED' || !control.passwordHash) return null;
    const secret = env.STORE_ACCESS_SECRET || env.META_ENCRYPTION_KEY || env.ADMIN_PASSWORD || '';
    if (!secret) return null;
    const hmac = crypto.createHmac('sha256', secret).update(`snake-store-access:${control.accessVersion}`).digest('hex');
    const value = `${control.accessVersion}.${hmac}`;
    return { name: 'snake_store_access', value, url: baseUrl, httpOnly: true, secure: false, sameSite: 'Lax' };
  } finally {
    await prisma.$disconnect();
  }
}
