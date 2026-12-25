import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prisma } from '../src/lib/db';
import { GET } from '../src/app/api/orders/[id]/payment-status/route';

async function main() {
  requireIsolatedTestDatabase();
  const token = 'a'.repeat(48);
  const order = await prisma.order.create({
    data: {
      number: `TST-${Date.now()}`,
      status: 'AWAITING_PAYMENT',
      paymentMethod: 'INSTAPAY',
      paymentStatus: 'UNPAID',
      subtotal: 1500, shipping: 0, total: 1500,
      customerName: 'Test', phone: '01012345678', city: 'Cairo', address: '123 Test',
      accessToken: token,
    },
  });
  await prisma.telegramOrderLink.create({
    data: { token: crypto.randomBytes(18).toString('base64url'), orderId: order.id, state: 'NEEDS_REVIEW', expiresAt: new Date(Date.now() + 100000) },
  });

  const wrong = await GET(new Request(`http://localhost/api/orders/${order.id}/payment-status?t=wrong`), { params: Promise.resolve({ id: order.id }) });
  assert.equal(wrong.status, 404);

  const right = await GET(new Request(`http://localhost/api/orders/${order.id}/payment-status?t=${token}`), { params: Promise.resolve({ id: order.id }) });
  assert.equal(right.status, 200);
  const body = await right.json();
  assert.equal(body.ok, true);
  assert.equal(body.paymentStatus, 'UNPAID');
  assert.equal(body.orderStatus, 'AWAITING_PAYMENT');
  assert.equal(body.linkState, 'NEEDS_REVIEW');

  await prisma.telegramOrderLink.deleteMany({ where: { orderId: order.id } });
  await prisma.order.delete({ where: { id: order.id } });
  await prisma.$disconnect();
  console.log('payment-status-route.test.ts: all assertions passed');
}

main().catch((e) => { console.error(e); process.exit(1); });