import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  NAV_GROUPS,
  MOBILE_NAV,
  isTaskRoute,
  taskParentHref,
  pageTitle,
} from '../src/lib/admin-navigation';

const expectedGroups = ['OVERVIEW', 'COMMERCE', 'BRAND & RELEASES', 'BUSINESS', 'CONTROL'];
assert.deepEqual(NAV_GROUPS.map((g) => g.label), expectedGroups, 'navigation groups must match the Commerce OS IA');

const allItems = NAV_GROUPS.flatMap((g) => g.items);
const hrefs = allItems.map((i) => i.href);
assert.equal(new Set(hrefs).size, hrefs.length, 'navigation hrefs must be unique');
assert.equal(new Set(NAV_GROUPS.map((g) => g.label)).size, NAV_GROUPS.length, 'group labels must be unique');
for (const item of allItems) {
  assert.ok(item.href.startsWith('/admin'), `href must be under /admin: ${item.href}`);
  assert.ok(item.label.length > 0, 'nav item label required');
  assert.ok(item.icon.length > 0, 'nav item icon required');
}

const required = [
  '/admin',
  '/admin/analytics',
  '/admin/orders',
  '/admin/products',
  '/admin/collections',
  '/admin/inventory',
  '/admin/customers',
  '/admin/abandoned-carts',
  '/admin/discounts',
  '/admin/newsletter',
  '/admin/drops',
  '/admin/scheduler',
  '/admin/content',
  '/admin/media',
  '/admin/lookbooks',
  '/admin/finance',
  '/admin/marketing',
  '/admin/finance?tab=reports',
  '/admin/automations',
  '/admin/store-control',
  '/admin/notifications',
  '/admin/integrations',
  '/admin/settings',
  '/admin/activity',
];
for (const href of required) assert.ok(hrefs.includes(href), `missing nav destination: ${href}`);

assert.ok(MOBILE_NAV.length <= 5, 'mobile nav must fit five tabs including More');
for (const item of MOBILE_NAV) {
  assert.ok(hrefs.includes(item.href), `mobile nav destination must exist in sidebar: ${item.href}`);
}
assert.deepEqual(
  MOBILE_NAV.map((i) => i.href),
  ['/admin', '/admin/orders', '/admin/products', '/admin/content'],
  'mobile primary tabs',
);

assert.equal(isTaskRoute('/admin/orders/order_123'), true);
assert.equal(isTaskRoute('/admin/customers/cust_123'), true);
assert.equal(isTaskRoute('/admin/content/hero'), true);
assert.equal(isTaskRoute('/admin/orders'), false);
assert.equal(isTaskRoute('/admin/products'), false);
assert.equal(taskParentHref('/admin/orders/order_123'), '/admin/orders');
assert.equal(taskParentHref('/admin/customers/cust_123'), '/admin/customers');
assert.equal(taskParentHref('/admin/orders'), '');

assert.equal(pageTitle('/admin'), 'لوحة التحكم');
assert.equal(pageTitle('/admin/media'), 'مكتبة الوسائط');
assert.equal(pageTitle('/admin/automations'), 'الأتمتة');
assert.equal(pageTitle('/admin/integrations'), 'التكاملات');
assert.equal(pageTitle('/admin/orders/order_123'), 'تفاصيل الطلب');
assert.equal(pageTitle('/admin/customers/cust_123'), 'ملف العميل');

const root = process.cwd();
const layout = fs.readFileSync(path.join(root, 'src/app/admin/(panel)/layout.tsx'), 'utf8');
assert.ok(layout.includes("import '../admin-mobile.css'"), 'admin-mobile.css must be imported');
const mobileCss = fs.readFileSync(path.join(root, 'src/app/admin/admin-mobile.css'), 'utf8');
assert.ok(mobileCss.includes('max-width: 900px'), 'mobile breakpoint required');
assert.ok(mobileCss.includes('env(safe-area-inset-bottom'), 'safe-area support required');
assert.ok(mobileCss.includes('.ad-root--task .ad-mobile-nav'), 'task mode must hide bottom nav');

console.log('navigation.test.ts: all assertions passed');
