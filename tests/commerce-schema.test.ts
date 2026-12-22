import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PERMISSIONS, hasPermission, permissionsFor } from '../src/lib/permissions';

const root = process.cwd();
const schemaText = fs.readFileSync(path.join(root, 'prisma', 'schema.prisma'), 'utf8');
const normalizePath = path.join(root, 'prisma', 'normalize-commerce.ts');
const normalizeText = fs.existsSync(normalizePath) ? fs.readFileSync(normalizePath, 'utf8') : '';

function modelBlock(name: string): string {
  const match = new RegExp(`model ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(schemaText);
  assert.ok(match, `schema must define model ${name}`);
  return match![1];
}

/** Asserts a model contains a field declaration starting with `fieldName` and matching `pattern`. */
function hasField(model: string, fieldName: string, pattern?: RegExp) {
  const block = modelBlock(model);
  const line = block
    .split('\n')
    .map((l) => l.trim())
    .find((l) => new RegExp(`^${fieldName}\\b`).test(l));
  assert.ok(line, `${model} must define field ${fieldName}`);
  if (pattern) {
    assert.match(line!, pattern, `${model}.${fieldName} must match ${pattern}`);
  }
}

function hasLine(model: string, pattern: RegExp, label: string) {
  const block = modelBlock(model);
  const lines = block.split('\n').map((l) => l.trim());
  assert.ok(
    lines.some((l) => pattern.test(l)),
    `${model} must contain ${label} (${pattern})`,
  );
}

function main() {
  // ---------- Permissions ----------
  const newPermissions = [
    'store.control',
    'scheduler.manage',
    'automation.view',
    'automation.manage',
    'integrations.view',
    'integrations.manage',
    'operations.manage',
  ] as const;

  for (const perm of newPermissions) {
    assert.ok((PERMISSIONS as readonly string[]).includes(perm), `PERMISSIONS must include ${perm}`);
    assert.equal(hasPermission('OWNER', perm), true, `OWNER must have ${perm}`);
    assert.equal(hasPermission('MANAGER', perm), true, `MANAGER must have ${perm}`);
    assert.equal(hasPermission('CONTENT_EDITOR', perm), false, `CONTENT_EDITOR must not have ${perm}`);
    assert.equal(hasPermission('ORDER_STAFF', perm), false, `ORDER_STAFF must not have ${perm}`);
  }

  // Existing role grants remain intact.
  assert.equal(hasPermission('CONTENT_EDITOR', 'drops.manage'), true);
  assert.equal(hasPermission('CONTENT_EDITOR', 'content.edit'), true);
  assert.equal(hasPermission('CONTENT_EDITOR', 'settings.manage'), false);
  assert.equal(hasPermission('ORDER_STAFF', 'orders.edit'), true);
  assert.equal(hasPermission('ORDER_STAFF', 'products.edit'), false);
  assert.equal(hasPermission('MANAGER', 'drops.manage'), false);
  assert.equal(permissionsFor('OWNER').length, PERMISSIONS.length);
  // Unknown roles fall back to ORDER_STAFF defaults.
  assert.equal(hasPermission('UNKNOWN', 'store.control'), false);
  assert.equal(hasPermission('UNKNOWN', 'orders.view'), true);

  // ---------- New models ----------
  const models = [
    'StoreControl',
    'ScheduledTask',
    'DropAccessCode',
    'DiscountCustomer',
    'AbandonedCart',
    'ProductCostHistory',
    'AutomationRule',
    'AutomationRun',
    'AutomationActionLog',
    'InternalTask',
    'ShippingProvider',
    'OrderReturn',
    'OrderReturnItem',
    'OrderExchange',
    'OrderExchangeItem',
    'MobileSession',
    'PushDevice',
  ];
  for (const name of models) modelBlock(name);

  // ---------- StoreControl ----------
  hasField('StoreControl', 'mode', /String\s+@default\("ONLINE"\)/);
  hasField('StoreControl', 'checkoutEnabled', /Boolean\s+@default\(true\)/);
  hasField('StoreControl', 'passwordHash', /String\?/);
  hasField('StoreControl', 'accessVersion', /Int\s+@default\(1\)/);
  hasField('StoreControl', 'maintenanceTitle', /String\?/);
  hasField('StoreControl', 'maintenanceMessage', /String\?\s+@db\.Text/);
  hasField('StoreControl', 'comingSoonTitle', /String\?/);
  hasField('StoreControl', 'comingSoonMessage', /String\?\s+@db\.Text/);
  hasField('StoreControl', 'comingSoonMediaUrl', /String\?/);
  hasField('StoreControl', 'emergencyTitle', /String\?/);
  hasField('StoreControl', 'emergencyMessage', /String\?\s+@db\.Text/);
  hasField('StoreControl', 'updatedAt', /DateTime\s+@updatedAt/);

  // ---------- ScheduledTask ----------
  hasField('ScheduledTask', 'type', /String/);
  hasField('ScheduledTask', 'status', /String\s+@default\("SCHEDULED"\)/);
  hasField('ScheduledTask', 'targetType', /String/);
  hasField('ScheduledTask', 'targetId', /String\?/);
  hasField('ScheduledTask', 'payload', /Json\?/);
  hasField('ScheduledTask', 'runAt', /DateTime/);
  hasField('ScheduledTask', 'dedupeKey', /String\?\s+@unique/);
  hasField('ScheduledTask', 'attempts', /Int\s+@default\(0\)/);
  hasField('ScheduledTask', 'maxAttempts', /Int\s+@default\(3\)/);
  hasField('ScheduledTask', 'lastError', /String\?\s+@db\.Text/);
  hasField('ScheduledTask', 'createdById', /String\?/);
  hasField('ScheduledTask', 'startedAt', /DateTime\?/);
  hasField('ScheduledTask', 'completedAt', /DateTime\?/);
  hasField('ScheduledTask', 'cancelledAt', /DateTime\?/);
  hasLine('ScheduledTask', /^@@index\(\[status, runAt\]\)$/, 'index on (status, runAt)');

  // ---------- DropAccessCode ----------
  hasField('DropAccessCode', 'dropId', /String/);
  hasField('DropAccessCode', 'drop', /Drop\s+@relation/);
  hasField('DropAccessCode', 'label', /String\?/);
  hasField('DropAccessCode', 'codeHash', /String\s+@unique/);
  hasField('DropAccessCode', 'maxUses', /Int\?/);
  hasField('DropAccessCode', 'uses', /Int\s+@default\(0\)/);
  hasField('DropAccessCode', 'expiresAt', /DateTime\?/);
  hasField('DropAccessCode', 'active', /Boolean\s+@default\(true\)/);

  // ---------- DiscountCustomer ----------
  hasField('DiscountCustomer', 'discountId', /String/);
  hasField('DiscountCustomer', 'discount', /Discount\s+@relation/);
  hasField('DiscountCustomer', 'customerId', /String/);
  hasField('DiscountCustomer', 'customer', /Customer\s+@relation/);
  hasLine('DiscountCustomer', /^@@id\(\[discountId, customerId\]\)$/, 'composite id');

  // ---------- AbandonedCart ----------
  hasField('AbandonedCart', 'token', /String\s+@unique/);
  hasField('AbandonedCart', 'customerId', /String\?/);
  hasField('AbandonedCart', 'phone', /String\?/);
  hasField('AbandonedCart', 'email', /String\?/);
  hasField('AbandonedCart', 'items', /Json/);
  hasField('AbandonedCart', 'subtotal', /Int\s+@default\(0\)/);
  hasField('AbandonedCart', 'status', /String\s+@default\("OPEN"\)/);
  hasField('AbandonedCart', 'recoveredOrderId', /String\?/);
  hasField('AbandonedCart', 'lastActivityAt', /DateTime\s+@default\(now\(\)\)/);

  // ---------- ProductCostHistory ----------
  hasField('ProductCostHistory', 'productId', /String/);
  hasField('ProductCostHistory', 'product', /Product\s+@relation/);
  hasField('ProductCostHistory', 'size', /String\?/);
  hasField('ProductCostHistory', 'oldCost', /Decimal\?\s+@db\.Decimal\(14, 2\)/);
  hasField('ProductCostHistory', 'newCost', /Decimal\?\s+@db\.Decimal\(14, 2\)/);
  hasField('ProductCostHistory', 'changedById', /String\?/);
  hasField('ProductCostHistory', 'changedBy', /AdminUser\?\s+@relation/);
  hasLine('ProductCostHistory', /^@@index\(\[productId, createdAt\]\)$/, 'index on (productId, createdAt)');

  // ---------- AutomationRule ----------
  hasField('AutomationRule', 'name', /String/);
  hasField('AutomationRule', 'trigger', /String/);
  hasField('AutomationRule', 'conditions', /Json\?/);
  hasField('AutomationRule', 'actions', /Json/);
  hasField('AutomationRule', 'enabled', /Boolean\s+@default\(true\)/);
  hasField('AutomationRule', 'lastRunAt', /DateTime\?/);
  hasField('AutomationRule', 'failureCount', /Int\s+@default\(0\)/);

  // ---------- AutomationRun ----------
  hasField('AutomationRun', 'ruleId', /String/);
  hasField('AutomationRun', 'rule', /AutomationRule\s+@relation/);
  hasField('AutomationRun', 'eventKey', /String/);
  hasField('AutomationRun', 'status', /String\s+@default\("PENDING"\)/);
  hasField('AutomationRun', 'attempts', /Int\s+@default\(0\)/);
  hasField('AutomationRun', 'maxAttempts', /Int\s+@default\(3\)/);
  hasField('AutomationRun', 'input', /Json\?/);
  hasField('AutomationRun', 'result', /Json\?/);
  hasField('AutomationRun', 'error', /String\?\s+@db\.Text/);
  hasLine('AutomationRun', /^@@unique\(\[ruleId, eventKey\]\)$/, 'unique (ruleId, eventKey)');

  // ---------- AutomationActionLog ----------
  hasField('AutomationActionLog', 'runId', /String/);
  hasField('AutomationActionLog', 'run', /AutomationRun\s+@relation/);
  hasField('AutomationActionLog', 'actionIndex', /Int/);
  hasField('AutomationActionLog', 'actionType', /String/);
  hasField('AutomationActionLog', 'status', /String\s+@default\("PENDING"\)/);
  hasField('AutomationActionLog', 'attempts', /Int\s+@default\(0\)/);
  hasField('AutomationActionLog', 'result', /Json\?/);
  hasField('AutomationActionLog', 'error', /String\?\s+@db\.Text/);
  hasLine('AutomationActionLog', /^@@unique\(\[runId, actionIndex\]\)$/, 'unique (runId, actionIndex)');

  // ---------- InternalTask ----------
  hasField('InternalTask', 'title', /String/);
  hasField('InternalTask', 'notes', /String\?\s+@db\.Text/);
  hasField('InternalTask', 'status', /String\s+@default\("OPEN"\)/);
  hasField('InternalTask', 'priority', /String\s+@default\("NORMAL"\)/);
  hasField('InternalTask', 'dueAt', /DateTime\?/);
  hasField('InternalTask', 'completedAt', /DateTime\?/);
  hasField('InternalTask', 'automationRunId', /String\?/);
  hasField('InternalTask', 'orderId', /String\?/);
  hasField('InternalTask', 'customerId', /String\?/);
  hasField('InternalTask', 'createdById', /String\?/);

  // ---------- ShippingProvider ----------
  hasField('ShippingProvider', 'name', /String/);
  hasField('ShippingProvider', 'code', /String\s+@unique/);
  hasField('ShippingProvider', 'mode', /String\s+@default\("MANUAL"\)/);
  hasField('ShippingProvider', 'active', /Boolean\s+@default\(true\)/);
  hasField('ShippingProvider', 'trackingUrlTemplate', /String\?/);
  hasField('ShippingProvider', 'apiBaseUrl', /String\?/);
  hasField('ShippingProvider', 'apiKeyEnc', /String\?\s+@db\.Text/);
  hasField('ShippingProvider', 'apiSecretEnc', /String\?\s+@db\.Text/);
  hasField('ShippingProvider', 'notes', /String\?\s+@db\.Text/);

  // ---------- OrderReturn ----------
  hasField('OrderReturn', 'orderId', /String/);
  hasField('OrderReturn', 'order', /Order\s+@relation/);
  hasField('OrderReturn', 'status', /String\s+@default\("REQUESTED"\)/);
  hasField('OrderReturn', 'reason', /String\?/);
  hasField('OrderReturn', 'note', /String\?\s+@db\.Text/);
  hasField('OrderReturn', 'refundAmount', /Decimal\s+@default\(0\)\s+@db\.Decimal\(14, 2\)/);
  hasField('OrderReturn', 'refundId', /String\?/);
  hasField('OrderReturn', 'shippingProviderId', /String\?/);
  hasField('OrderReturn', 'trackingNumber', /String\?/);
  hasField('OrderReturn', 'createdById', /String\?/);
  hasField('OrderReturn', 'completedAt', /DateTime\?/);

  // ---------- OrderReturnItem ----------
  hasField('OrderReturnItem', 'returnId', /String/);
  hasField('OrderReturnItem', 'return', /OrderReturn\s+@relation/);
  hasField('OrderReturnItem', 'orderItemId', /Int/);
  hasField('OrderReturnItem', 'orderItem', /OrderItem\s+@relation/);
  hasField('OrderReturnItem', 'quantity', /Int/);
  hasField('OrderReturnItem', 'condition', /String\?/);
  hasField('OrderReturnItem', 'restock', /Boolean\s+@default\(false\)/);
  hasField('OrderReturnItem', 'restockedAt', /DateTime\?/);
  hasLine('OrderReturnItem', /^@@unique\(\[returnId, orderItemId\]\)$/, 'unique (returnId, orderItemId)');

  // ---------- OrderExchange ----------
  hasField('OrderExchange', 'orderId', /String/);
  hasField('OrderExchange', 'order', /Order\s+@relation/);
  hasField('OrderExchange', 'returnId', /String\?/);
  hasField('OrderExchange', 'status', /String\s+@default\("REQUESTED"\)/);
  hasField('OrderExchange', 'reason', /String\?/);
  hasField('OrderExchange', 'note', /String\?\s+@db\.Text/);
  hasField('OrderExchange', 'createdById', /String\?/);
  hasField('OrderExchange', 'completedAt', /DateTime\?/);

  // ---------- OrderExchangeItem ----------
  hasField('OrderExchangeItem', 'exchangeId', /String/);
  hasField('OrderExchangeItem', 'exchange', /OrderExchange\s+@relation/);
  hasField('OrderExchangeItem', 'productId', /String/);
  hasField('OrderExchangeItem', 'product', /Product\s+@relation/);
  hasField('OrderExchangeItem', 'size', /String/);
  hasField('OrderExchangeItem', 'quantity', /Int/);
  hasField('OrderExchangeItem', 'stockAppliedAt', /DateTime\?/);

  // ---------- MobileSession ----------
  hasField('MobileSession', 'adminId', /String/);
  hasField('MobileSession', 'admin', /AdminUser\s+@relation/);
  hasField('MobileSession', 'accessTokenHash', /String\s+@unique/);
  hasField('MobileSession', 'refreshTokenHash', /String\s+@unique/);
  hasField('MobileSession', 'accessExpiresAt', /DateTime/);
  hasField('MobileSession', 'refreshExpiresAt', /DateTime/);
  hasField('MobileSession', 'deviceId', /String\?/);
  hasField('MobileSession', 'deviceName', /String\?/);
  hasField('MobileSession', 'platform', /String\?/);
  hasField('MobileSession', 'appVersion', /String\?/);
  hasField('MobileSession', 'revokedAt', /DateTime\?/);
  hasField('MobileSession', 'lastSeenAt', /DateTime\s+@default\(now\(\)\)/);
  hasLine('MobileSession', /^@@index\(\[adminId, revokedAt\]\)$/, 'index on (adminId, revokedAt)');

  // ---------- PushDevice ----------
  hasField('PushDevice', 'adminId', /String/);
  hasField('PushDevice', 'admin', /AdminUser\s+@relation/);
  hasField('PushDevice', 'provider', /String\s+@default\("EXPO"\)/);
  hasField('PushDevice', 'platform', /String/);
  hasField('PushDevice', 'tokenHash', /String\s+@unique/);
  hasField('PushDevice', 'tokenEnc', /String\s+@db\.Text/);
  hasField('PushDevice', 'deviceId', /String\?/);
  hasField('PushDevice', 'deviceName', /String\?/);
  hasField('PushDevice', 'appVersion', /String\?/);
  hasField('PushDevice', 'enabled', /Boolean\s+@default\(true\)/);
  hasField('PushDevice', 'revokedAt', /DateTime\?/);
  hasField('PushDevice', 'lastSeenAt', /DateTime/);
  hasLine('PushDevice', /^@@index\(\[adminId, revokedAt\]\)$/, 'index on (adminId, revokedAt)');

  // ---------- Additive fields on existing models (with defaults) ----------
  hasField('Order', 'shippingDiscount', /Int\s+@default\(0\)/);
  hasField('Customer', 'tags', /String\[\]\s+@default\(\[\]\)/);
  hasField('Customer', 'vipOverride', /Boolean\?/);
  hasField('Discount', 'automatic', /Boolean\s+@default\(false\)/);
  hasField('Discount', 'buyQuantity', /Int\?/);
  hasField('Discount', 'getQuantity', /Int\?/);
  hasField('Discount', 'dropId', /String\?/);
  hasField('Discount', 'drop', /Drop\?\s+@relation/);
  hasField('Drop', 'earlyAccessAt', /DateTime\?/);
  hasField('Drop', 'closeAt', /DateTime\?/);
  hasField('Drop', 'archivedAt', /DateTime\?/);
  hasField('Drop', 'requireAccessCode', /Boolean\s+@default\(false\)/);
  hasField('Drop', 'accessMode', /String\s+@default\("PUBLIC"\)/);

  // ---------- Back-relations ----------
  hasField('AdminUser', 'mobileSessions', /MobileSession\[\]/);
  hasField('AdminUser', 'pushDevices', /PushDevice\[\]/);
  hasField('AdminUser', 'productCostChanges', /ProductCostHistory\[\]/);
  hasField('Product', 'costHistory', /ProductCostHistory\[\]/);
  hasField('Product', 'exchangeItems', /OrderExchangeItem\[\]/);
  hasField('Customer', 'discountCustomers', /DiscountCustomer\[\]/);
  hasField('Customer', 'abandonedCarts', /AbandonedCart\[\]/);
  hasField('Drop', 'accessCodes', /DropAccessCode\[\]/);
  hasField('Drop', 'discounts', /Discount\[\]/);
  hasField('Discount', 'customers', /DiscountCustomer\[\]/);
  hasField('Order', 'returns', /OrderReturn\[\]/);
  hasField('Order', 'exchanges', /OrderExchange\[\]/);
  hasField('OrderItem', 'returnItems', /OrderReturnItem\[\]/);
  hasField('Refund', 'orderReturn', /OrderReturn\?/);
  hasField('ShippingProvider', 'returns', /OrderReturn\[\]/);
  hasField('AutomationRule', 'runs', /AutomationRun\[\]/);
  hasField('AutomationRun', 'actions', /AutomationActionLog\[\]/);
  hasField('SizeStock', 'costHistory', /ProductCostHistory\[\]/);

  // ---------- Existing product id behavior unchanged (additive) ----------
  const productBlock = modelBlock('Product');
  const productIdLine = productBlock
    .split('\n')
    .map((l) => l.trim())
    .find((l) => /^id\b/.test(l));
  assert.ok(productIdLine && /^id\s+String\s+@id$/.test(productIdLine), 'Product.id must keep its existing definition');

  // ---------- Normalization script ----------
  assert.match(normalizeText, /storeControl/, 'normalize script must touch StoreControl');
  assert.match(normalizeText, /PUBLISHED/, 'normalize script must convert legacy PUBLISHED drop status');
  assert.match(normalizeText, /LIVE/, 'normalize script must convert legacy PUBLISHED drop status to LIVE');
  assert.match(normalizeText, /process\.exitCode\s*=\s*1|process\.exit\(1\)/, 'normalize script must exit non-zero on failure');
}

try {
  main();
  console.log('commerce-schema.test.ts: all checks passed');
} catch (error) {
  console.error('commerce-schema.test.ts failed:', error);
  process.exit(1);
}
