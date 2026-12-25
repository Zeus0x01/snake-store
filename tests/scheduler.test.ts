import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import {
  cancelTask,
  processScheduledTasksThrottled,
  registerScheduledHandler,
  runDueScheduledTasks,
  scheduleTask,
  validateStoreStatusPayload,
} from '../src/server/scheduler';
import { registerSchedulerOverride } from '../src/server/scheduler-overrides';

const prisma = new PrismaClient();

const cleanupTaskIds: string[] = [];
const cleanupProductIds: string[] = [];
const cleanupSettingKeys: string[] = ['scheduler:last-opportunistic'];
const cleanupActivityResourceIds: string[] = [];

function uid(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`.toLowerCase();
}

async function main() {
  requireIsolatedTestDatabase();
  // Isolation comes from the `ids` filter on runDueScheduledTasks, never from a
  // far-future logical clock: a future `now` would claim every real SCHEDULED
  // task in this shared dev DB and execute it prematurely. All direct runs
  // below pass only this test's own task ids.
  const baseNow = new Date();

  // ---------- STORE_STATUS payload validation (pure) ----------
  assert.equal(validateStoreStatusPayload({ mode: 'MAINTENANCE' }), null);
  assert.equal(validateStoreStatusPayload({ mode: 'online' }), null, 'mode matching is case-insensitive');
  assert.equal(validateStoreStatusPayload({ mode: 'BOGUS' })?.includes('Invalid STORE_STATUS mode'), true);
  assert.equal(validateStoreStatusPayload({}), 'STORE_STATUS payload is required (provide at least mode)');
  assert.equal(validateStoreStatusPayload(null)?.includes('payload is required'), true);
  assert.equal(validateStoreStatusPayload('MAINTENANCE')?.includes('must be a JSON object'), true);
  assert.equal(validateStoreStatusPayload({ mode: 'ONLINE', nope: 1 })?.includes('Unknown STORE_STATUS payload field'), true);
  assert.equal(validateStoreStatusPayload({ checkoutEnabled: 'yes' })?.includes('must be a boolean'), true);
  assert.equal(
    validateStoreStatusPayload({ maintenanceMessage: 'x'.repeat(5001) })?.includes('exceeds 5000 characters'),
    true,
  );
  assert.equal(validateStoreStatusPayload({ comingSoonMediaUrl: 'ftp://example.com/x' })?.includes('valid http(s) URL'), true);
  assert.equal(validateStoreStatusPayload({ comingSoonMediaUrl: 'https://example.com/x.png' }), null);

  // ---------- Overrides registered in scheduler-overrides are honored by runDueScheduledTasks ----------
  // This runs before any runDueScheduledTasks call in this process:
  // registerSchedulerOverride only stores the handler in the overrides module,
  // so it can only take effect if runDueScheduledTasks lazily imports that
  // module and applies its overrides before dispatch (the cron path).
  let overridesModuleCalls = 0;
  registerSchedulerOverride('DROP_CLOSE', async () => {
    overridesModuleCalls += 1;
  });
  const tOverride = await scheduleTask({
    type: 'DROP_CLOSE',
    targetType: 'Drop',
    targetId: 'overrides-module-test',
    runAt: new Date(baseNow.getTime() - 1000),
  });
  cleanupTaskIds.push(tOverride.id);
  cleanupActivityResourceIds.push(tOverride.id);
  const overrideRun = await runDueScheduledTasks({ now: baseNow, ids: [tOverride.id] });
  assert.equal(overridesModuleCalls, 1, 'override from scheduler-overrides must be observed by runDueScheduledTasks');
  assert.equal(overrideRun.published, 1);
  assert.equal(overrideRun.processed, 1);

  // ---------- Default PRODUCT_PUBLISH handler + idempotent single execution ----------
  const productId = uid('test-prod');
  await prisma.product.create({
    data: {
      id: productId,
      slug: uid('test-prod-slug'),
      name: 'Scheduler Test Product',
      nameAr: 'منتج اختبار',
      type: 'TEST',
      code: 'TEST',
      sizeLabel: 'M',
      sub: 'Test',
      blurb: 'Test product for scheduler',
      price: 100,
      color: 'black',
      accent: '#000000',
      care: 'Test',
      active: false,
      status: 'DRAFT',
      publishedAt: null,
    },
  });
  cleanupProductIds.push(productId);
  cleanupActivityResourceIds.push(productId);

  const t1 = await scheduleTask({
    type: 'PRODUCT_PUBLISH',
    targetType: 'Product',
    targetId: productId,
    runAt: new Date(baseNow.getTime() - 1000),
  });
  cleanupTaskIds.push(t1.id);
  cleanupActivityResourceIds.push(t1.id);

  const firstRun = await runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t1.id] });
  assert.equal(firstRun.published, 1, 'due PRODUCT_PUBLISH task should be published');
  assert.equal(firstRun.processed, 1);
  assert.equal(firstRun.failed, 0);

  const task1 = await prisma.scheduledTask.findUnique({ where: { id: t1.id } });
  assert.ok(task1);
  assert.equal(task1!.status, 'PUBLISHED');
  assert.equal(task1!.attempts, 1);
  assert.ok(task1!.completedAt, 'completedAt should be set');
  assert.equal(task1!.lastError, null);

  const product = await prisma.product.findUnique({ where: { id: productId } });
  assert.ok(product);
  assert.equal(product!.active, true);
  assert.equal(product!.status, 'ACTIVE');
  assert.ok(product!.publishedAt, 'publishedAt should be set');

  const secondRun = await runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t1.id] });
  assert.equal(secondRun.processed, 0, 'published task must not run again');
  assert.equal(secondRun.published, 0);
  assert.equal(secondRun.failed, 0);

  // ---------- STORE_STATUS default handler rejects invalid payloads (before any override) ----------
  // maxAttempts 1 so a rejected payload lands in FAILED visibly instead of retrying.
  const badMode = await scheduleTask({
    type: 'STORE_STATUS',
    targetType: 'StoreControl',
    targetId: 'primary',
    payload: { mode: 'BOGUS_MODE' },
    runAt: new Date(baseNow.getTime() - 1000),
    maxAttempts: 1,
  });
  cleanupTaskIds.push(badMode.id);
  cleanupActivityResourceIds.push(badMode.id);
  const badModeRun = await runDueScheduledTasks({ now: baseNow, ids: [badMode.id] });
  assert.equal(badModeRun.failed, 1);
  assert.equal(badModeRun.published, 0);
  const badModeRow = await prisma.scheduledTask.findUnique({ where: { id: badMode.id } });
  assert.equal(badModeRow!.status, 'FAILED');
  assert.match(badModeRow!.lastError || '', /Invalid STORE_STATUS mode/);

  const emptyPayload = await scheduleTask({
    type: 'STORE_STATUS',
    targetType: 'StoreControl',
    targetId: 'primary',
    runAt: new Date(baseNow.getTime() - 1000),
    maxAttempts: 1,
  });
  cleanupTaskIds.push(emptyPayload.id);
  cleanupActivityResourceIds.push(emptyPayload.id);
  const emptyRun = await runDueScheduledTasks({ now: baseNow, ids: [emptyPayload.id] });
  assert.equal(emptyRun.failed, 1, 'empty STORE_STATUS payload must fail instead of silently publishing');
  const emptyRow = await prisma.scheduledTask.findUnique({ where: { id: emptyPayload.id } });
  assert.equal(emptyRow!.status, 'FAILED');
  assert.match(emptyRow!.lastError || '', /payload is required/);

  // ---------- Concurrent execution: claimed once, handler invoked once ----------
  let concurrentHandlerCalls = 0;
  registerScheduledHandler('STORE_STATUS', async () => {
    concurrentHandlerCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  const t2 = await scheduleTask({
    type: 'STORE_STATUS',
    targetType: 'StoreControl',
    targetId: 'primary',
    payload: { mode: 'MAINTENANCE' },
    runAt: new Date(baseNow.getTime() - 2000),
  });
  cleanupTaskIds.push(t2.id);
  cleanupActivityResourceIds.push(t2.id);

  const [raceA, raceB] = await Promise.all([
    runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t2.id] }),
    runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t2.id] }),
  ]);
  assert.equal(concurrentHandlerCalls, 1, 'concurrent runs must not execute the same task twice');
  assert.equal(raceA.published + raceB.published, 1);
  assert.equal(raceA.processed + raceB.processed, 1);
  assert.equal(raceA.failed + raceB.failed, 0);
  assert.ok(raceA.skipped + raceB.skipped <= 1);

  const task2 = await prisma.scheduledTask.findUnique({ where: { id: t2.id } });
  assert.equal(task2!.status, 'PUBLISHED');
  assert.equal(task2!.attempts, 1);

  const afterRace = await runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t2.id] });
  assert.equal(afterRace.processed, 0);
  assert.equal(concurrentHandlerCalls, 1);

  // ---------- Failing handler: attempts increment, retry backoff, then FAILED ----------
  registerScheduledHandler('SECTION_PUBLISH', async () => {
    throw new Error('boom failure');
  });
  const t3 = await scheduleTask({
    type: 'SECTION_PUBLISH',
    targetType: 'HomepageSection',
    targetId: 'missing-section',
    runAt: new Date(baseNow.getTime() - 1000),
    maxAttempts: 2,
  });
  cleanupTaskIds.push(t3.id);
  cleanupActivityResourceIds.push(t3.id);

  const failRun1 = await runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t3.id] });
  assert.equal(failRun1.failed, 1);
  assert.equal(failRun1.published, 0);
  const task3a = await prisma.scheduledTask.findUnique({ where: { id: t3.id } });
  assert.equal(task3a!.status, 'SCHEDULED');
  assert.equal(task3a!.attempts, 1);
  assert.match(task3a!.lastError || '', /boom failure/);
  assert.equal(task3a!.runAt.getTime(), baseNow.getTime() + 1 * 5 * 60 * 1000, 'retry backoff must be attempts * 5 minutes');
  assert.equal(task3a!.completedAt, null);

  const tooEarly = await runDueScheduledTasks({ now: new Date(baseNow.getTime() + 60 * 1000), limit: 50, ids: [t3.id] });
  assert.equal(tooEarly.processed, 0, 'task must not run before retry runAt');

  const failRun2 = await runDueScheduledTasks({ now: new Date(baseNow.getTime() + 6 * 60 * 1000), limit: 50, ids: [t3.id] });
  assert.equal(failRun2.failed, 1);
  const task3b = await prisma.scheduledTask.findUnique({ where: { id: t3.id } });
  assert.equal(task3b!.status, 'FAILED');
  assert.equal(task3b!.attempts, 2);
  assert.match(task3b!.lastError || '', /boom failure/);

  const afterFail = await runDueScheduledTasks({ now: new Date(baseNow.getTime() + 60 * 60 * 1000), limit: 50, ids: [t3.id] });
  assert.equal(afterFail.processed, 0);

  // ---------- Cancel prevents execution ----------
  let pageHandlerCalls = 0;
  registerScheduledHandler('PAGE_PUBLISH', async () => {
    pageHandlerCalls += 1;
  });
  const t4 = await scheduleTask({
    type: 'PAGE_PUBLISH',
    targetType: 'ContentPage',
    targetId: 'not-published',
    runAt: new Date(baseNow.getTime() - 1000),
  });
  cleanupTaskIds.push(t4.id);
  cleanupActivityResourceIds.push(t4.id);

  assert.equal(await cancelTask(t4.id), true);
  const task4 = await prisma.scheduledTask.findUnique({ where: { id: t4.id } });
  assert.equal(task4!.status, 'CANCELLED');
  assert.ok(task4!.cancelledAt);
  assert.equal(await cancelTask(t4.id), false, 'cancelling an already cancelled task returns false');
  const afterCancel = await runDueScheduledTasks({ now: baseNow, limit: 50, ids: [t4.id] });
  assert.equal(afterCancel.processed, 0);
  assert.equal(pageHandlerCalls, 0);

  // ---------- dedupeKey returns existing task ----------
  const dedupeKey = uid('dedupe');
  const d1 = await scheduleTask({
    type: 'DISCOUNT_START',
    targetType: 'Discount',
    targetId: 'not-due',
    runAt: new Date(baseNow.getTime() + 60 * 60 * 1000),
    dedupeKey,
  });
  cleanupTaskIds.push(d1.id);
  cleanupActivityResourceIds.push(d1.id);
  const d2 = await scheduleTask({
    type: 'DISCOUNT_START',
    targetType: 'Discount',
    targetId: 'not-due',
    runAt: new Date(baseNow.getTime() + 2 * 60 * 60 * 1000),
    dedupeKey,
  });
  assert.equal(d2.id, d1.id, 'same dedupeKey must return existing task');
  const dedupeCount = await prisma.scheduledTask.count({ where: { dedupeKey } });
  assert.equal(dedupeCount, 1);

  // ---------- Unknown handler type -> FAILED with "No handler registered" ----------
  const unknown = await prisma.scheduledTask.create({
    data: {
      type: 'UNKNOWN_TEST_TYPE',
      status: 'SCHEDULED',
      targetType: 'Test',
      targetId: 'x',
      runAt: new Date(baseNow.getTime() - 1000),
      maxAttempts: 3,
    },
  });
  cleanupTaskIds.push(unknown.id);
  cleanupActivityResourceIds.push(unknown.id);
  const unknownRun = await runDueScheduledTasks({ now: baseNow, limit: 50, ids: [unknown.id] });
  assert.equal(unknownRun.failed, 1);
  const unknownRow = await prisma.scheduledTask.findUnique({ where: { id: unknown.id } });
  assert.equal(unknownRow!.status, 'FAILED');
  assert.equal(unknownRow!.lastError, 'No handler registered');

  // ---------- Throttled opportunistic run skips within 20s, runs after ----------
  let throttledCalls = 0;
  registerScheduledHandler('DROP_ARCHIVE', async () => {
    throttledCalls += 1;
  });
  const throttleNow = new Date(baseNow.getTime() + 3 * 60 * 60 * 1000);
  await prisma.storeSetting.upsert({
    where: { key: 'scheduler:last-opportunistic' },
    create: { key: 'scheduler:last-opportunistic', group: 'scheduler', value: { at: throttleNow.toISOString() } },
    update: { value: { at: throttleNow.toISOString() } },
  });
  const t6 = await scheduleTask({
    type: 'DROP_ARCHIVE',
    targetType: 'Drop',
    targetId: 'throttle-test',
    runAt: new Date(throttleNow.getTime() - 1000),
  });
  cleanupTaskIds.push(t6.id);
  cleanupActivityResourceIds.push(t6.id);

  await processScheduledTasksThrottled(new Date(throttleNow.getTime() + 10_000), { ids: [t6.id] });
  const skippedRow = await prisma.scheduledTask.findUnique({ where: { id: t6.id } });
  assert.equal(skippedRow!.status, 'SCHEDULED');
  assert.equal(throttledCalls, 0, 'throttled run should skip within 20 seconds');

  await processScheduledTasksThrottled(new Date(throttleNow.getTime() + 25_000), { ids: [t6.id] });
  assert.equal(throttledCalls, 1, 'throttled run should execute after 20 seconds');
  const ranRow = await prisma.scheduledTask.findUnique({ where: { id: t6.id } });
  assert.equal(ranRow!.status, 'PUBLISHED');
}

async function cleanup() {
  try {
    if (cleanupTaskIds.length) {
      await prisma.scheduledTask.deleteMany({ where: { id: { in: cleanupTaskIds } } });
    }
    if (cleanupProductIds.length) {
      await prisma.product.deleteMany({ where: { id: { in: cleanupProductIds } } });
    }
    if (cleanupSettingKeys.length) {
      await prisma.storeSetting.deleteMany({ where: { key: { in: cleanupSettingKeys } } });
    }
    if (cleanupActivityResourceIds.length) {
      await prisma.activityLog.deleteMany({ where: { resourceId: { in: cleanupActivityResourceIds } } });
    }
  } catch (error) {
    console.error('scheduler.test cleanup failed:', error);
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then(async () => {
    await cleanup();
    console.log('scheduler.test.ts: all checks passed');
  })
  .catch(async (error) => {
    await cleanup();
    console.error('scheduler.test.ts failed:', error);
    process.exit(1);
  });
