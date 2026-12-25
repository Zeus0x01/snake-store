import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import {
  AUTOMATION_ACTIONS,
  AUTOMATION_TRIGGERS,
  automationDedupeKey,
  deriveEventKey,
  matchesAutomationConditions,
  validateAutomationRule,
} from '../src/lib/automations';
import { prisma } from '../src/lib/db';
import {
  createAutomationRule,
  dispatchAutomationTrigger,
  retryAutomationRun,
} from '../src/server/automations';

async function main() {
  requireIsolatedTestDatabase();
  // ---------- Pure validation ----------
  assert.ok(AUTOMATION_TRIGGERS.includes('NEW_ORDER_CREATED'));
  assert.ok(AUTOMATION_TRIGGERS.includes('ORDER_DELIVERED'));
  assert.ok(AUTOMATION_TRIGGERS.includes('PAYMENT_VERIFIED'));
  assert.ok(AUTOMATION_TRIGGERS.includes('STOCK_BELOW_THRESHOLD'));
  assert.ok(AUTOMATION_TRIGGERS.includes('DROP_LAUNCH_TIME_REACHED'));
  assert.ok(AUTOMATION_TRIGGERS.includes('DISCOUNT_EXPIRED'));
  assert.ok(AUTOMATION_TRIGGERS.includes('ORDER_CANCELLED'));
  assert.ok(AUTOMATION_ACTIONS.includes('CREATE_INTERNAL_TASK'));

  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'SEND_ADMIN_NOTIFICATION' }] }).ok,
    true,
  );
  assert.equal(validateAutomationRule({ name: '', trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'SEND_ADMIN_NOTIFICATION' }] }).ok, false);
  assert.equal(validateAutomationRule({ name: 'x'.repeat(101), trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'SEND_ADMIN_NOTIFICATION' }] }).ok, false);
  assert.equal(validateAutomationRule({ name: 'rule', trigger: 'UNKNOWN', actions: [{ type: 'SEND_ADMIN_NOTIFICATION' }] }).ok, false);
  assert.equal(validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: [] }).ok, false);
  assert.equal(validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'NOPE' }] }).ok, false);
  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: new Array(11).fill({ type: 'SEND_ADMIN_NOTIFICATION' }) }).ok,
    false,
  );
  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', conditions: { hack: 1 }, actions: [{ type: 'SEND_ADMIN_NOTIFICATION' }] }).ok,
    false,
  );
  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'SEND_CUSTOMER_NOTIFICATION' }] }).ok,
    false,
  );
  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'CREATE_INTERNAL_TASK' }] }).ok,
    false,
  );
  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', actions: [{ type: 'UPDATE_STOREFRONT_CONTENT' }] }).ok,
    false,
  );
  assert.equal(
    validateAutomationRule({
      name: 'rule',
      trigger: 'NEW_ORDER_CREATED',
      conditions: { minTotal: 3000, paymentMethod: 'COD', customerTag: 'VIP' },
      actions: [{ type: 'SEND_ADMIN_NOTIFICATION', title: 'big order' }, { type: 'CREATE_INTERNAL_TASK', title: 'follow up', dueInHours: 24 }],
    }).ok,
    true,
  );
  assert.equal(
    validateAutomationRule({ name: 'rule', trigger: 'NEW_ORDER_CREATED', conditions: { minTotal: 500, maxTotal: 100 }, actions: [{ type: 'SEND_ADMIN_NOTIFICATION' }] }).ok,
    false,
  );

  // ---------- Conditions ----------
  const payload = {
    orderId: 'o1',
    total: 4000,
    paymentMethod: 'COD',
    orderStatus: 'PLACED',
    items: [{ productId: 'p1', size: 'L' }],
    dropId: 'd1',
    customerTags: ['VIP', 'Returning'],
  };
  assert.equal(matchesAutomationConditions(null, payload), true);
  assert.equal(matchesAutomationConditions({}, payload), true);
  assert.equal(matchesAutomationConditions({ minTotal: 3000 }, payload), true);
  assert.equal(matchesAutomationConditions({ minTotal: 5000 }, payload), false);
  assert.equal(matchesAutomationConditions({ maxTotal: 5000 }, payload), true);
  assert.equal(matchesAutomationConditions({ maxTotal: 1000 }, payload), false);
  assert.equal(matchesAutomationConditions({ paymentMethod: 'cod' }, payload), true);
  assert.equal(matchesAutomationConditions({ paymentMethod: 'INSTAPAY' }, payload), false);
  assert.equal(matchesAutomationConditions({ orderStatus: 'PLACED' }, payload), true);
  assert.equal(matchesAutomationConditions({ orderStatus: 'DELIVERED' }, payload), false);
  assert.equal(matchesAutomationConditions({ productId: 'p1' }, payload), true);
  assert.equal(matchesAutomationConditions({ productId: 'p2' }, payload), false);
  assert.equal(matchesAutomationConditions({ dropId: 'd1' }, payload), true);
  assert.equal(matchesAutomationConditions({ dropId: 'd2' }, payload), false);
  assert.equal(matchesAutomationConditions({ customerTag: 'vip' }, payload), true);
  assert.equal(matchesAutomationConditions({ customerTag: 'blocked' }, payload), false);
  assert.equal(matchesAutomationConditions({ minTotal: 100 }, {}), false);
  assert.equal(matchesAutomationConditions({ paymentMethod: 'COD' }, {}), false);

  // ---------- Keys ----------
  assert.equal(automationDedupeKey('r1', 'evt'), 'automation:r1:evt');
  assert.equal(deriveEventKey('NEW_ORDER_CREATED', { orderId: 'abc' }), 'order.created:abc');
  assert.equal(deriveEventKey('DROP_LAUNCH_TIME_REACHED', { dropId: 'd9' }), 'drop.launched:d9');
  assert.equal(deriveEventKey('PAYMENT_VERIFIED', { orderId: 'abc' }), 'order.payment.verified:abc');
  assert.equal(deriveEventKey('ORDER_CANCELLED', { orderId: 'abc' }), 'order.cancelled:abc');
  assert.equal(deriveEventKey('DISCOUNT_EXPIRED', { discountId: 'x1' }), 'discount.expired:x1');

  // ---------- DB integration ----------
  const adminRow = await prisma.adminUser.findFirst({ select: { id: true } });
  const adminId = adminRow?.id || 'test-admin';
  const createdRules: string[] = [];
  const createdRuns: string[] = [];
  const createdTasks: string[] = [];
  const createdNotifications: string[] = [];
  try {
    const rule = await createAutomationRule(adminId, {
      name: '__test_automation_rule__',
      trigger: 'NEW_ORDER_CREATED',
      conditions: { minTotal: 1000 },
      actions: [
        { type: 'SEND_ADMIN_NOTIFICATION', title: 'Test automation notification', body: 'Big order' },
        { type: 'CREATE_INTERNAL_TASK', title: '__test_task_from_automation__' },
      ],
    });
    createdRules.push(rule.id);

    const eventKey = `test.event:${Date.now()}`;
    const first = await dispatchAutomationTrigger('NEW_ORDER_CREATED', eventKey, { orderId: 'test-o1', total: 5000 });
    assert.ok(first.runs >= 1, 'first dispatch creates a run');
    const second = await dispatchAutomationTrigger('NEW_ORDER_CREATED', eventKey, { orderId: 'test-o1', total: 5000 });
    assert.equal(second.runs, 0, 'duplicate eventKey must not create a second run');

    const runs = await prisma.automationRun.findMany({ where: { ruleId: rule.id, eventKey }, include: { actions: true } });
    assert.equal(runs.length, 1, 'exactly one run for duplicate event');
    createdRuns.push(...runs.map((r) => r.id));
    assert.equal(runs[0].status, 'SUCCESS');
    assert.equal(runs[0].actions.length, 2);
    assert.ok(runs[0].actions.every((a) => a.status === 'SUCCESS'));

    const tasks = await prisma.internalTask.findMany({ where: { automationRunId: runs[0].id } });
    assert.equal(tasks.length, 1, 'exactly one internal task created');
    createdTasks.push(...tasks.map((t) => t.id));

    const notifications = await prisma.notification.findMany({ where: { dedupeKey: { startsWith: `automation:${runs[0].id}:` } } });
    assert.equal(notifications.length, 1, 'exactly one admin notification created');
    createdNotifications.push(...notifications.map((n) => n.id));

    // Re-dispatching the same event key must not duplicate anything.
    await dispatchAutomationTrigger('NEW_ORDER_CREATED', eventKey, { orderId: 'test-o1', total: 5000 });
    assert.equal(await prisma.internalTask.count({ where: { automationRunId: runs[0].id } }), 1);

    // Conditions false → run SUCCESS skipped, no task/notification.
    const skipRule = await createAutomationRule(adminId, {
      name: '__test_automation_conditions__',
      trigger: 'ORDER_CANCELLED',
      conditions: { minTotal: 999999 },
      actions: [{ type: 'CREATE_INTERNAL_TASK', title: '__test_should_not_exist__' }],
    });
    createdRules.push(skipRule.id);
    const skipKey = `test.skip:${Date.now()}`;
    await dispatchAutomationTrigger('ORDER_CANCELLED', skipKey, { orderId: 'test-o2', total: 10 });
    const skipRun = await prisma.automationRun.findFirst({ where: { ruleId: skipRule.id, eventKey: skipKey } });
    assert.ok(skipRun);
    createdRuns.push(skipRun!.id);
    assert.equal(skipRun!.status, 'SUCCESS');
    assert.equal((skipRun!.result as { skipped?: boolean } | null)?.skipped, true);
    assert.equal(await prisma.internalTask.count({ where: { automationRunId: skipRun!.id } }), 0);

    // Failing action → RETRYING; fix rule; retry succeeds without re-running successful actions.
    const failRule = await createAutomationRule(adminId, {
      name: '__test_automation_retry__',
      trigger: 'ORDER_DELIVERED',
      actions: [
        { type: 'CREATE_INTERNAL_TASK', title: '__test_retry_task__' },
        { type: 'SEND_CUSTOMER_NOTIFICATION', message: 'hi' },
      ],
    });
    createdRules.push(failRule.id);
    const failKey = `test.retry:${Date.now()}`;
    await dispatchAutomationTrigger('ORDER_DELIVERED', failKey, { orderId: '' });
    const failRun = await prisma.automationRun.findFirst({ where: { ruleId: failRule.id, eventKey: failKey }, include: { actions: true } });
    assert.ok(failRun);
    createdRuns.push(failRun!.id);
    assert.equal(failRun!.status, 'RETRYING');
    assert.equal(failRun!.actions[0].status, 'SUCCESS');
    assert.equal(failRun!.actions[1].status, 'FAILED');
    const retryTaskCount = await prisma.internalTask.count({ where: { automationRunId: failRun!.id } });
    assert.equal(retryTaskCount, 1);
    for (const t of await prisma.internalTask.findMany({ where: { automationRunId: failRun!.id }, select: { id: true } })) createdTasks.push(t.id);

    // Remove the failing action, then retry — the already successful task action is not re-executed.
    await prisma.automationRule.update({
      where: { id: failRule.id },
      data: { actions: [{ type: 'CREATE_INTERNAL_TASK', title: '__test_retry_task__' }] as never },
    });
    const retried = await retryAutomationRun(failRun!.id);
    assert.equal(retried.ok, true);
    assert.equal(retried.status, 'SUCCESS');
    assert.equal(await prisma.internalTask.count({ where: { automationRunId: failRun!.id } }), 1, 'success task not duplicated on retry');
    const retriedActions = await prisma.automationActionLog.findMany({ where: { runId: failRun!.id } });
    assert.equal(retriedActions[0].attempts, 1, 'successful action was not re-executed');

    // Cleanup notifications created by the fail rule (none expected).
    const failNotifs = await prisma.notification.findMany({ where: { dedupeKey: { startsWith: `automation:${failRun!.id}:` } } });
    createdNotifications.push(...failNotifs.map((n) => n.id));

    console.log('automations.test.ts: all assertions passed');
  } finally {
    await prisma.internalTask.deleteMany({ where: { id: { in: createdTasks } } }).catch(() => undefined);
    await prisma.notification.deleteMany({ where: { id: { in: createdNotifications } } }).catch(() => undefined);
    if (createdRuns.length) await prisma.automationRun.deleteMany({ where: { id: { in: createdRuns } } }).catch(() => undefined);
    if (createdRules.length) await prisma.automationRule.deleteMany({ where: { id: { in: createdRules } } }).catch(() => undefined);
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
