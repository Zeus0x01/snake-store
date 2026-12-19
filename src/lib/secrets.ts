import crypto from 'crypto';

const PREFIX = 'v1';

function encryptionKey(): Buffer {
  const raw = process.env.META_ENCRYPTION_KEY || process.env.ADMIN_PASSWORD || '';
  if (!raw) throw new Error('META_ENCRYPTION_KEY is not configured');
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  if (/^[A-Za-z0-9+/]{43}=?$/.test(raw)) {
    try {
      const b = Buffer.from(raw, 'base64');
      if (b.length === 32) return b;
    } catch {
      // fall through to scrypt derivation
    }
  }
  return crypto.scryptSync(raw, 'snake-meta-secret-v1', 32);
}

export function secretStorageConfigured(): boolean {
  return Boolean(process.env.META_ENCRYPTION_KEY || process.env.ADMIN_PASSWORD);
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) throw new Error('cannot encrypt empty secret');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== PREFIX) throw new Error('invalid secret payload');
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
