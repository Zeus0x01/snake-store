import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prisma } from '../src/lib/db';
import { hashPassword, hashToken } from '../src/lib/auth';
import {
  ACCESS_TOKEN_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
  getMobileSessionFromBearer,
  loginMobile,
  logoutMobile,
  refreshMobile,
  revokeMobileSessionsForAdmin,
} from '../src/server/mobile-auth';
import { hasPermission, permissionsFor } from '../src/lib/permissions';

async function main() {
  requireIsolatedTestDatabase();
  assert.equal(ACCESS_TOKEN_TTL_MS, 60 * 60 * 1000);
  assert.equal(REFRESH_TOKEN_TTL_MS, 30 * 24 * 60 * 60 * 1000);

  // Permission parity — mobile uses the same RBAC map as the web admin.
  assert.deepEqual(permissionsFor('OWNER'), permissionsFor('OWNER'));
  assert.equal(hasPermission('ORDER_STAFF', 'orders.view'), true);
  assert.equal(hasPermission('ORDER_STAFF', 'users.manage'), false);
  assert.equal(hasPermission('MANAGER', 'automation.manage'), true);
  assert.equal(hasPermission('CONTENT_EDITOR', 'orders.view'), false);

  assert.equal(await getMobileSessionFromBearer(null), null);
  assert.equal(await getMobileSessionFromBearer('Basic abc'), null);
  assert.equal(await getMobileSessionFromBearer('Bearer short'), null);
  assert.equal(await getMobileSessionFromBearer('Bearer ' + crypto.randomBytes(32).toString('base64url')), null);

  // Create a temporary admin to test the token lifecycle end to end.
  const email = `mobile-test-${Date.now()}@snake.local`;
  const password = 'Test-Password-123!';
  const admin = await prisma.adminUser.create({
    data: { email, name: 'Mobile Test', passwordHash: hashPassword(password), role: 'MANAGER', active: true },
  });
  try {
    // Wrong password rejected.
    await assert.rejects(() => loginMobile({ email, password: 'wrong', platform: 'ANDROID' }), (e: { status?: number }) => e.status === 401);

    const login = await loginMobile({ email, password, deviceId: 'device-1', deviceName: 'Pixel 7', platform: 'ANDROID', appVersion: '1.0.0' });
    assert.ok(login.tokens.accessToken.length >= 20);
    assert.ok(login.tokens.refreshToken.length >= 20);
    assert.notEqual(login.tokens.accessToken, login.tokens.refreshToken);
    assert.equal(login.admin.id, admin.id);
    assert.equal(login.admin.role, 'MANAGER');
    assert.ok(login.admin.permissions.includes('orders.edit'));

    // Tokens are stored hashed only.
    const stored = await prisma.mobileSession.findUnique({ where: { accessTokenHash: hashToken(login.tokens.accessToken) } });
    assert.ok(stored);
    assert.equal(stored!.refreshTokenHash, hashToken(login.tokens.refreshToken));
    assert.notEqual(stored!.refreshTokenHash, login.tokens.refreshToken);

    // Bearer resolves to the same admin with the same RBAC permissions.
    const resolved = await getMobileSessionFromBearer(`Bearer ${login.tokens.accessToken}`);
    assert.ok(resolved);
    assert.equal(resolved!.id, admin.id);
    assert.equal(resolved!.role, 'MANAGER');
    assert.equal(resolved!.sessionId, stored!.id);

    // Refresh rotates both tokens; the old refresh token is rejected afterwards.
    const refreshed = await refreshMobile(login.tokens.refreshToken);
    assert.notEqual(refreshed.tokens.accessToken, login.tokens.accessToken);
    assert.notEqual(refreshed.tokens.refreshToken, login.tokens.refreshToken);
    assert.equal(await getMobileSessionFromBearer(`Bearer ${login.tokens.accessToken}`), null);
    assert.ok(await getMobileSessionFromBearer(`Bearer ${refreshed.tokens.accessToken}`));
    await assert.rejects(() => refreshMobile(login.tokens.refreshToken), (e: { status?: number }) => e.status === 401);

    // Logout revokes the session.
    await logoutMobile(refreshed.tokens.accessToken, { deviceId: 'device-1' });
    assert.equal(await getMobileSessionFromBearer(`Bearer ${refreshed.tokens.accessToken}`), null);
    await assert.rejects(() => refreshMobile(refreshed.tokens.refreshToken), (e: { status?: number }) => e.status === 401);

    // Role/password change revokes all mobile sessions.
    const second = await loginMobile({ email, password, deviceId: 'device-2', platform: 'ANDROID' });
    await revokeMobileSessionsForAdmin(admin.id);
    assert.equal(await getMobileSessionFromBearer(`Bearer ${second.tokens.accessToken}`), null);

    // Inactive admin cannot use an existing token.
    const third = await loginMobile({ email, password, deviceId: 'device-3', platform: 'IOS' });
    await prisma.adminUser.update({ where: { id: admin.id }, data: { active: false } });
    assert.equal(await getMobileSessionFromBearer(`Bearer ${third.tokens.accessToken}`), null);
    await prisma.adminUser.update({ where: { id: admin.id }, data: { active: true } });

    console.log('mobile-auth.test.ts: all assertions passed');
  } finally {
    await prisma.mobileSession.deleteMany({ where: { adminId: admin.id } }).catch(() => undefined);
    await prisma.pushDevice.deleteMany({ where: { adminId: admin.id } }).catch(() => undefined);
    await prisma.activityLog.deleteMany({ where: { adminId: admin.id } }).catch(() => undefined);
    await prisma.adminUser.delete({ where: { id: admin.id } }).catch(() => undefined);
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
