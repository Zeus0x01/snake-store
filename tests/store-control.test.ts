import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import {
  evaluateStoreAccess,
  createAccessCookieValue,
  verifyAccessCookieValue,
  parseAccessCookieVersion,
  hashStorePassword,
  verifyStorePasswordHash,
  getStoreAccessSecret,
  toPublicStoreControlShape,
  STORE_MODES,
  STORE_ACCESS_COOKIE,
} from '../src/lib/store-control';
import {
  getStoreControl,
  updateStoreControl,
  verifyStorePassword,
  scheduleStoreStatus,
  applyScheduledStoreStatus,
  getStorefrontGate,
  assertCheckoutAvailable,
  StoreUnavailableError,
} from '../src/server/store-control';
import { runDueScheduledTasks, scheduleTask, cancelTask } from '../src/server/scheduler';
import { createOrder, OrderError } from '../src/lib/orders';

const prisma = new PrismaClient();
const cleanupTaskIds: string[] = [];
let originalControl: Awaited<ReturnType<typeof prisma.storeControl.findUnique>> = null;
let originalOpportunistic: Awaited<ReturnType<typeof prisma.storeSetting.findUnique>> = null;
let originalLogIds = new Set<string>();
let adminIdForTest = 'store-control-test-admin';

async function main() {
  requireIsolatedTestDatabase();
  // ---------- Pure: evaluateStoreAccess matrix ----------
  const base = { checkoutEnabled: true, hasAccessCookie: false, accessVersion: 3, cookieVersion: null as number | null };

  assert.deepEqual(evaluateStoreAccess({ ...base, mode: 'ONLINE' }), {
    allowed: true, checkoutAllowed: true, reason: null, mode: 'ONLINE',
  });
  for (const mode of ['OFFLINE', 'MAINTENANCE', 'COMING_SOON', 'EMERGENCY'] as const) {
    assert.deepEqual(evaluateStoreAccess({ ...base, mode }), {
      allowed: false, checkoutAllowed: false, reason: 'STORE_UNAVAILABLE', mode,
    }, `${mode} must block browsing and checkout`);
  }
  // Unknown mode fails closed.
  assert.equal(evaluateStoreAccess({ ...base, mode: 'BOGUS' }).mode, 'OFFLINE');
  assert.equal(evaluateStoreAccess({ ...base, mode: 'BOGUS' }).allowed, false);

  // Checkout disabled is independent: browsing stays allowed, checkout does not.
  assert.deepEqual(evaluateStoreAccess({ ...base, mode: 'ONLINE', checkoutEnabled: false }), {
    allowed: true, checkoutAllowed: false, reason: 'CHECKOUT_DISABLED', mode: 'ONLINE',
  });

  // Password protected: no cookie / stale version blocked, matching version allowed.
  assert.deepEqual(evaluateStoreAccess({ ...base, mode: 'PASSWORD_PROTECTED' }), {
    allowed: false, checkoutAllowed: false, reason: 'PASSWORD_REQUIRED', mode: 'PASSWORD_PROTECTED',
  });
  assert.equal(
    evaluateStoreAccess({ ...base, mode: 'PASSWORD_PROTECTED', hasAccessCookie: true, cookieVersion: 2 }).allowed,
    false,
    'cookie version mismatch must block',
  );
  assert.equal(
    evaluateStoreAccess({ ...base, mode: 'PASSWORD_PROTECTED', hasAccessCookie: true, cookieVersion: 2 }).reason,
    'PASSWORD_REQUIRED',
  );
  assert.deepEqual(
    evaluateStoreAccess({ ...base, mode: 'PASSWORD_PROTECTED', hasAccessCookie: true, cookieVersion: 3 }),
    { allowed: true, checkoutAllowed: true, reason: null, mode: 'PASSWORD_PROTECTED' },
  );
  // Password gate passed but checkout disabled still blocks checkout only.
  assert.deepEqual(
    evaluateStoreAccess({ ...base, mode: 'PASSWORD_PROTECTED', hasAccessCookie: true, cookieVersion: 3, checkoutEnabled: false }),
    { allowed: true, checkoutAllowed: false, reason: 'CHECKOUT_DISABLED', mode: 'PASSWORD_PROTECTED' },
  );
  // Modes are case-insensitive on input.
  assert.equal(evaluateStoreAccess({ ...base, mode: 'maintenance' }).mode, 'MAINTENANCE');

  // Admin bypass: browsing always allowed; checkout still respects checkoutEnabled / mode class.
  assert.equal(evaluateStoreAccess({ ...base, mode: 'EMERGENCY', isAdmin: true }).allowed, true);
  assert.equal(evaluateStoreAccess({ ...base, mode: 'EMERGENCY', isAdmin: true }).checkoutAllowed, false);
  assert.equal(evaluateStoreAccess({ ...base, mode: 'OFFLINE', isAdmin: true, checkoutEnabled: false }).checkoutAllowed, false);
  assert.equal(evaluateStoreAccess({ ...base, mode: 'MAINTENANCE', isAdmin: true }).allowed, true);

  assert.ok(STORE_MODES.includes('PASSWORD_PROTECTED'));
  assert.equal(STORE_ACCESS_COOKIE, 'snake_store_access');

  // ---------- Pure: cookie sign/verify, tamper, version ----------
  const secret = 'test-secret-value';
  const cookie = createAccessCookieValue(3, secret);
  assert.ok(cookie.startsWith('3.'));
  assert.equal(verifyAccessCookieValue(cookie, 3, secret), true);
  assert.equal(verifyAccessCookieValue(cookie, 4, secret), false, 'wrong version must fail');
  assert.equal(verifyAccessCookieValue(cookie, 3, 'other-secret'), false, 'wrong secret must fail');
  const tampered = cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0');
  assert.equal(verifyAccessCookieValue(tampered, 3, secret), false, 'tampered cookie must fail');
  assert.equal(verifyAccessCookieValue(undefined, 3, secret), false);
  assert.equal(verifyAccessCookieValue('', 3, secret), false);
  assert.equal(verifyAccessCookieValue(cookie, 3, ''), false, 'empty secret must fail');
  assert.equal(parseAccessCookieVersion(cookie), 3);
  assert.equal(parseAccessCookieVersion('not-a-cookie'), null);
  assert.equal(parseAccessCookieVersion(undefined), null);
  // Deterministic for same version+secret.
  assert.equal(createAccessCookieValue(3, secret), cookie);

  // Secret precedence: STORE_ACCESS_SECRET || META_ENCRYPTION_KEY || ADMIN_PASSWORD
  const savedEnv = {
    s: process.env.STORE_ACCESS_SECRET,
    m: process.env.META_ENCRYPTION_KEY,
    a: process.env.ADMIN_PASSWORD,
    cookieSecret: process.env.STORE_ACCESS_SECRET,
  };
  try {
    delete process.env.STORE_ACCESS_SECRET;
    delete process.env.META_ENCRYPTION_KEY;
    process.env.ADMIN_PASSWORD = 'admin-fallback';
    assert.equal(getStoreAccessSecret(), 'admin-fallback');
    process.env.META_ENCRYPTION_KEY = 'meta-key';
    assert.equal(getStoreAccessSecret(), 'meta-key');
    process.env.STORE_ACCESS_SECRET = 'store-secret';
    assert.equal(getStoreAccessSecret(), 'store-secret');
  } finally {
    if (savedEnv.s === undefined) delete process.env.STORE_ACCESS_SECRET; else process.env.STORE_ACCESS_SECRET = savedEnv.s;
    if (savedEnv.m === undefined) delete process.env.META_ENCRYPTION_KEY; else process.env.META_ENCRYPTION_KEY = savedEnv.m;
    if (savedEnv.a === undefined) delete process.env.ADMIN_PASSWORD; else process.env.ADMIN_PASSWORD = savedEnv.a;
  }

  // ---------- Pure: password hashing ----------
  const hash = hashStorePassword('correct horse battery');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(hash.includes('correct horse'), false);
  assert.equal(verifyStorePasswordHash('correct horse battery', hash), true);
  assert.equal(verifyStorePasswordHash('wrong password', hash), false);
  assert.equal(verifyStorePasswordHash('correct horse battery', 'garbage'), false);
  assert.equal(verifyStorePasswordHash('correct horse battery', ''), false);
  // Salted: same password hashes differently.
  assert.notEqual(hashStorePassword('correct horse battery'), hash);

  // ---------- Pure: public shape (API/smoke helper) ----------
  const pub = toPublicStoreControlShape({
    mode: 'MAINTENANCE',
    checkoutEnabled: false,
    passwordHash: 'scrypt:should-never-leak',
    accessVersion: 9,
    maintenanceTitle: 'صيانة',
    maintenanceMessage: 'نعود قريبًا',
    comingSoonTitle: null,
    comingSoonMessage: null,
    comingSoonMediaUrl: null,
    comingSoonDropAt: null,
    emergencyTitle: null,
    emergencyMessage: null,
  } as never);
  assert.deepEqual(Object.keys(pub).sort(), [
    'checkoutEnabled', 'comingSoonDropAt', 'comingSoonMediaUrl', 'comingSoonMessage', 'comingSoonTitle',
    'emergencyMessage', 'emergencyTitle', 'maintenanceMessage', 'maintenanceTitle', 'mode',
  ]);
  assert.equal('passwordHash' in pub, false);
  assert.equal('accessVersion' in pub, false);
  assert.equal(pub.mode, 'MAINTENANCE');
  assert.equal(pub.checkoutEnabled, false);
  assert.equal(pub.maintenanceTitle, 'صيانة');
  assert.deepEqual(toPublicStoreControlShape(null), {
    mode: 'ONLINE', checkoutEnabled: true, maintenanceTitle: null, maintenanceMessage: null,
    comingSoonTitle: null, comingSoonMessage: null, comingSoonMediaUrl: null, comingSoonDropAt: null,
    emergencyTitle: null, emergencyMessage: null,
  });

  // ---------- DB-backed server behaviour (snapshot + restore) ----------
  originalControl = await prisma.storeControl.findUnique({ where: { id: 'primary' } });
  originalOpportunistic = await prisma.storeSetting.findUnique({ where: { key: 'scheduler:last-opportunistic' } });
  originalLogIds = new Set((await prisma.activityLog.findMany({ where: { resourceType: 'StoreControl' }, select: { id: true } })).map((r) => r.id));
  const anyAdmin = await prisma.adminUser.findFirst({ select: { id: true } });
  if (anyAdmin) adminIdForTest = anyAdmin.id;

  const control = await getStoreControl();
  assert.equal(control.id, 'primary');
  assert.ok(STORE_MODES.includes(control.mode as never), `mode ${control.mode} must be valid`);

  // Normalize: clean initial state for deterministic assertions.
  const beforePassword = await updateStoreControl(adminIdForTest, {
    mode: 'ONLINE', checkoutEnabled: true, clearPassword: true, maintenanceTitle: '  صيانة مجدولة  ',
  });
  assert.equal(beforePassword.mode, 'ONLINE');
  assert.equal(beforePassword.maintenanceTitle, 'صيانة مجدولة', 'text fields are trimmed');
  assert.equal(beforePassword.passwordHash, null);
  assert.equal(await verifyStorePassword('store-test-pass'), false, 'no password set -> verify false');

  // Password set: hashed, verifies, bumps accessVersion.
  const withPassword = await updateStoreControl(adminIdForTest, { password: 'store-test-pass' });
  assert.ok(withPassword.passwordHash);
  assert.ok(withPassword.passwordHash!.startsWith('scrypt:'));
  assert.equal(withPassword.passwordHash!.includes('store-test-pass'), false);
  assert.ok(withPassword.accessVersion > beforePassword.accessVersion, 'password change bumps accessVersion');
  assert.equal(await verifyStorePassword('store-test-pass'), true);
  assert.equal(await verifyStorePassword('wrong-password'), false);

  // Password-protected gate without cookie.
  await updateStoreControl(adminIdForTest, { mode: 'PASSWORD_PROTECTED', checkoutEnabled: true });
  const pwGate = await getStorefrontGate();
  assert.equal(pwGate.mode, 'PASSWORD_PROTECTED');
  assert.equal(pwGate.allowed, false);
  assert.equal(pwGate.reason, 'PASSWORD_REQUIRED');

  // Scheduled apply: MAINTENANCE blocks everything.
  await applyScheduledStoreStatus({ mode: 'MAINTENANCE', checkoutEnabled: false });
  let gate = await getStorefrontGate();
  assert.equal(gate.mode, 'MAINTENANCE');
  assert.equal(gate.allowed, false);
  assert.equal(gate.checkoutAllowed, false);
  assert.equal(gate.reason, 'STORE_UNAVAILABLE');
  await assert.rejects(
    () => assertCheckoutAvailable(),
    (e: unknown) => e instanceof StoreUnavailableError && e.code === 'STORE_UNAVAILABLE',
  );

  // Checkout disabled only: browsing allowed, createOrder rejects with 503 + code.
  await applyScheduledStoreStatus({ mode: 'ONLINE', checkoutEnabled: false });
  gate = await getStorefrontGate();
  assert.equal(gate.allowed, true);
  assert.equal(gate.checkoutAllowed, false);
  assert.equal(gate.reason, 'CHECKOUT_DISABLED');
  await assert.rejects(
    () => assertCheckoutAvailable(),
    (e: unknown) => e instanceof StoreUnavailableError && e.code === 'CHECKOUT_DISABLED',
  );
  await assert.rejects(
    () => createOrder({} as never),
    (e: unknown) => e instanceof OrderError && e.status === 503 && e.code === 'CHECKOUT_DISABLED',
  );

  // Back online + checkout enabled.
  await applyScheduledStoreStatus({ mode: 'ONLINE', checkoutEnabled: true });
  gate = await getStorefrontGate();
  assert.deepEqual(
    { allowed: gate.allowed, checkoutAllowed: gate.checkoutAllowed, reason: gate.reason },
    { allowed: true, checkoutAllowed: true, reason: null },
  );
  await assertCheckoutAvailable(); // must not throw

  // Scheduling: future, deduped by runAt+mode, past rejected.
  const runAt = new Date(Date.now() + 60 * 60 * 1000);
  runAt.setMilliseconds(0);
  const s1 = await scheduleStoreStatus(adminIdForTest, { mode: 'COMING_SOON', checkoutEnabled: true, runAt, label: 'اختبار' });
  cleanupTaskIds.push(s1.id);
  const s2 = await scheduleStoreStatus(adminIdForTest, { mode: 'COMING_SOON', checkoutEnabled: true, runAt, label: 'اختبار' });
  assert.equal(s2.id, s1.id, 'same runAt+mode dedupes');
  const scheduledRow = await prisma.scheduledTask.findUnique({ where: { id: s1.id } });
  assert.equal(scheduledRow!.type, 'STORE_STATUS');
  assert.equal(scheduledRow!.status, 'SCHEDULED');
  await assert.rejects(
    () => scheduleStoreStatus(adminIdForTest, { mode: 'ONLINE', runAt: new Date(Date.now() - 1000) }),
    /future/i,
  );

  // Scheduler default STORE_STATUS handler delegates to applyScheduledStoreStatus.
  const dueTask = await scheduleTask({
    type: 'STORE_STATUS',
    targetType: 'StoreControl',
    targetId: 'primary',
    payload: { mode: 'COMING_SOON', checkoutEnabled: true },
    runAt: new Date(Date.now() - 1000),
    createdById: adminIdForTest,
  });
  cleanupTaskIds.push(dueTask.id);
  const run = await runDueScheduledTasks({ now: new Date(), ids: [dueTask.id] });
  assert.equal(run.published, 1);
  const afterScheduled = await getStoreControl();
  assert.equal(afterScheduled.mode, 'COMING_SOON', 'scheduler handler must apply status via store-control');
  await applyScheduledStoreStatus({ mode: 'ONLINE', checkoutEnabled: true });

  // Clearing the password bumps version and re-blocks verification.
  const vBeforeClear = (await getStoreControl()).accessVersion;
  const cleared = await updateStoreControl(adminIdForTest, { clearPassword: true });
  assert.equal(cleared.passwordHash, null);
  assert.ok(cleared.accessVersion > vBeforeClear);
  assert.equal(await verifyStorePassword('store-test-pass'), false);

  // Mode PASSWORD_PROTECTED without any password must be rejected.
  await assert.rejects(
    () => updateStoreControl(adminIdForTest, { mode: 'PASSWORD_PROTECTED' }),
    /password/i,
  );

  // Cancel the future scheduled task used above (cleanup also deletes it).
  assert.equal(await cancelTask(s1.id, adminIdForTest), true);
}

async function cleanup() {
  try {
    if (cleanupTaskIds.length) await prisma.scheduledTask.deleteMany({ where: { id: { in: cleanupTaskIds } } });
    // Restore StoreControl to its pre-test snapshot.
    if (originalControl) {
      await prisma.storeControl.upsert({
        where: { id: 'primary' },
        create: { id: 'primary' },
        update: {
          mode: originalControl.mode,
          checkoutEnabled: originalControl.checkoutEnabled,
          passwordHash: originalControl.passwordHash,
          accessVersion: originalControl.accessVersion,
          maintenanceTitle: originalControl.maintenanceTitle,
          maintenanceMessage: originalControl.maintenanceMessage,
          comingSoonTitle: originalControl.comingSoonTitle,
          comingSoonMessage: originalControl.comingSoonMessage,
          comingSoonMediaUrl: originalControl.comingSoonMediaUrl,
          emergencyTitle: originalControl.emergencyTitle,
          emergencyMessage: originalControl.emergencyMessage,
          updatedById: originalControl.updatedById,
        },
      });
    } else {
      await prisma.storeControl.deleteMany({ where: { id: 'primary' } });
    }
    if (originalOpportunistic) {
      await prisma.storeSetting.upsert({
        where: { key: 'scheduler:last-opportunistic' },
        create: { key: 'scheduler:last-opportunistic', group: originalOpportunistic.group, value: originalOpportunistic.value as never, updatedBy: originalOpportunistic.updatedBy },
        update: { value: originalOpportunistic.value as never, updatedBy: originalOpportunistic.updatedBy },
      });
    } else {
      await prisma.storeSetting.deleteMany({ where: { key: 'scheduler:last-opportunistic' } });
    }
    const currentLogs = await prisma.activityLog.findMany({ where: { resourceType: 'StoreControl' }, select: { id: true } });
    const newLogIds = currentLogs.map((r) => r.id).filter((id) => !originalLogIds.has(id));
    if (newLogIds.length) await prisma.activityLog.deleteMany({ where: { id: { in: newLogIds } } });
  } catch (error) {
    console.error('store-control.test cleanup failed:', error);
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then(async () => {
    await cleanup();
    console.log('store-control.test.ts: all checks passed');
  })
  .catch(async (error) => {
    await cleanup();
    console.error('store-control.test.ts failed:', error);
    process.exit(1);
  });
