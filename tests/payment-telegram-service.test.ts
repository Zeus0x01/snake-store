import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { prisma } from '../src/lib/db';
import { requireIsolatedTestDatabase } from './helpers/isolated-db';
import { generateTelegramLinkToken } from '../src/lib/payment-telegram';
import {
  getOrCreateOrderTelegramLink,
  handleTelegramUpdate,
  verifyWebSubmission,
  syncManualPaymentDecision,
  type PaymentTelegramDeps,
} from '../src/server/payment-telegram';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const ORDER_CREATED = new Date('2026-12-24T15:00:00Z');
const NOW = new Date('2026-12-24T16:00:00Z');
const GOOD_TEXT = [
  'إنستاباي',
  'المبلغ: 1,500.00 جنيه',
  'إلى: ahmed@instapay',
  'التاريخ: 24/12/2026 05:30 م',
  'رقم العملية: IPN-884412',
].join('\n');
const BAD_TEXT = GOOD_TEXT.replace('1,500.00', '1,400.00');

const createdOrderIds: string[] = [];
const createdMediaIds: string[] = [];
const createdAdminIds: string[] = [];
const rateChatIds: string[] = [];
const savedEnv = { instapay: process.env.INSTAPAY_URL, name: process.env.INSTAPAY_RECIPIENT_NAME };

async function makeOrder(opts: { total?: number; paymentStatus?: string; status?: string } = {}) {
  const total = opts.total ?? 1500;
  const order = await prisma.order.create({
    data: {
      number: `TST-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: opts.status ?? 'AWAITING_PAYMENT',
      paymentMethod: 'INSTAPAY',
      paymentStatus: opts.paymentStatus ?? 'UNPAID',
      subtotal: total,
      shipping: 0,
      total,
      customerName: 'Test Customer',
      phone: `010${Math.floor(10000000 + Math.random() * 89999999)}`,
      city: 'Cairo',
      address: '123 Test Street, Cairo',
      accessToken: crypto.randomBytes(24).toString('hex'),
      createdAt: ORDER_CREATED,
    },
  });
  createdOrderIds.push(order.id);
  return order;
}

function fakeDeps(overrides: Partial<PaymentTelegramDeps> = {}) {
  const sent: { chatId: string; text: string }[] = [];
  const admin: string[] = [];
  const deps: PaymentTelegramDeps = {
    pushNotifications: false,
    now: () => NOW,
    sendMessage: async (chatId, text) => {
      sent.push({ chatId, text });
      return true;
    },
    notifyAdmin: async (text) => {
      admin.push(text);
    },
    getFile: async () => ({ filePath: 'photos/p.jpg', fileSize: PNG.length }),
    downloadFile: async () => PNG,
    runOcr: async () => ({ text: GOOD_TEXT, confidence: 92 }),
    ...overrides,
  };
  return { deps, sent, admin };
}

function photoUpdate(chatId: string, messageId: number) {
  return {
    update_id: messageId,
    message: {
      message_id: messageId,
      chat: { id: Number(chatId) },
      photo: [{ file_id: 'file-1', width: 1280, height: 720, file_size: PNG.length }],
    },
  };
}

function startUpdate(chatId: string, messageId: number, token: string) {
  return {
    update_id: messageId,
    message: {
      message_id: messageId,
      chat: { id: Number(chatId) },
      text: `/start ${token}`,
    },
  };
}

async function linkChat(orderId: string, chatId: string) {
  const link = await getOrCreateOrderTelegramLink(orderId, { now: () => NOW });
  const result = await handleTelegramUpdate(startUpdate(chatId, 100, link.token), fakeDeps().deps);
  assert.equal(result.action, 'linked', `linkChat failed for ${chatId}: ${result.action}`);
  rateChatIds.push(chatId);
  return link;
}

async function cleanup() {
  if (createdOrderIds.length) {
    await prisma.notification.deleteMany({ where: { relatedOrderId: { in: createdOrderIds } } });
    for (const id of createdOrderIds) {
      const media = await prisma.paymentSubmission.findMany({
        where: { orderId: id },
        select: { proofMediaId: true },
      });
      for (const m of media) if (m.proofMediaId) createdMediaIds.push(m.proofMediaId);
    }
    await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
  }
  if (createdMediaIds.length) {
    await prisma.mediaAsset.deleteMany({ where: { id: { in: createdMediaIds } } });
  }
  if (createdAdminIds.length) {
    await prisma.adminUser.deleteMany({ where: { id: { in: createdAdminIds } } });
  }
  if (rateChatIds.length) {
    await prisma.rateLimitBucket.deleteMany({
      where: { key: { in: rateChatIds.map((c) => `telegram-proof:${c}`) } },
    });
  }
  if (savedEnv.instapay === undefined) delete process.env.INSTAPAY_URL;
  else process.env.INSTAPAY_URL = savedEnv.instapay;
  if (savedEnv.name === undefined) delete process.env.INSTAPAY_RECIPIENT_NAME;
  else process.env.INSTAPAY_RECIPIENT_NAME = savedEnv.name;
}

async function testLinkLifecycle() {
  const order = await makeOrder();
  const first = await getOrCreateOrderTelegramLink(order.id, { now: () => NOW });
  const second = await getOrCreateOrderTelegramLink(order.id, { now: () => NOW });
  assert.equal(first.token, second.token);
  assert.equal(first.expiresAt.getTime(), NOW.getTime() + 72 * 3600 * 1000);
  assert.equal(first.state, 'PENDING');
  await prisma.telegramOrderLink.update({
    where: { token: first.token },
    data: { expiresAt: new Date(NOW.getTime() - 1000) },
  });
  const fresh = await getOrCreateOrderTelegramLink(order.id, { now: () => NOW });
  assert.notEqual(fresh.token, first.token);
  assert.equal(fresh.state, 'PENDING');
}

async function testStartBinding() {
  const order = await makeOrder();
  const link = await getOrCreateOrderTelegramLink(order.id, { now: () => NOW });
  const { deps, sent } = fakeDeps();
  const result = await handleTelegramUpdate(startUpdate('2001', 100, link.token), deps);
  assert.deepEqual(result, { handled: true, action: 'linked' });
  const row = await prisma.telegramOrderLink.findUnique({ where: { token: link.token } });
  assert.equal(row?.chatId, '2001');
  assert.equal(row?.state, 'LINKED');
  assert.ok(row?.linkedAt);
  assert.ok(sent.some((m) => m.text.includes(order.number) && m.text.includes('1500 EGP')));

  const other = fakeDeps();
  const mismatch = await handleTelegramUpdate(startUpdate('2002', 101, link.token), other.deps);
  assert.deepEqual(mismatch, { handled: true, action: 'chat_mismatch' });
  const rowAfter = await prisma.telegramOrderLink.findUnique({ where: { token: link.token } });
  assert.equal(rowAfter?.chatId, '2001');
  assert.ok(other.sent.some((m) => m.text.includes('مستخدم من حساب تاني')));

  const unknown = fakeDeps();
  const invalid = await handleTelegramUpdate(startUpdate('2003', 102, generateTelegramLinkToken()), unknown.deps);
  assert.deepEqual(invalid, { handled: true, action: 'invalid_token' });
  assert.ok(unknown.sent.some((m) => m.text.includes('مش صالح')));
}

async function testPhotoAutoVerify() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder();
  await linkChat(order.id, '3001');
  const { deps, sent, admin } = fakeDeps();
  const result = await handleTelegramUpdate(photoUpdate('3001', 201), deps);
  assert.deepEqual(result, { handled: true, action: 'auto_verified' });

  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.paymentStatus, 'PAID');
  assert.equal(orderRow?.status, 'CONFIRMED');
  assert.ok(orderRow?.paymentVerifiedAt);
  assert.equal(orderRow?.paymentRef, 'IPN-884412');
  assert.notEqual(orderRow?.paymentFee, null);

  const submission = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: 'tg:3001:201' },
  });
  assert.equal(submission?.status, 'VERIFIED');
  assert.equal(submission?.autoVerified, true);
  assert.equal(submission?.source, 'TELEGRAM');
  assert.equal(submission?.reference, 'IPN-884412');
  assert.ok(submission?.proofMediaId);
  const summary = submission?.ocrSummary as Record<string, any>;
  assert.equal(summary.decision, 'AUTO_VERIFY');
  assert.deepEqual(summary.checks, { amount: true, recipient: true, date: true });

  const link = await prisma.telegramOrderLink.findFirst({ where: { orderId: order.id }, orderBy: { createdAt: 'desc' } });
  assert.equal(link?.state, 'AUTO_VERIFIED');

  const notification = await prisma.notification.findUnique({
    where: { dedupeKey: `payment-verified:${order.id}` },
  });
  assert.equal(notification?.type, 'PAYMENT_VERIFIED');
  const deliveries = await prisma.notificationDelivery.findMany({ where: { notificationId: notification!.id } });
  assert.ok(deliveries.length > 0);
  assert.deepEqual([...new Set(deliveries.map((d) => d.channel))], ['IN_APP']);

  const events = await prisma.orderEvent.findMany({ where: { orderId: order.id } });
  const eventTypes = events.map((e) => e.type);
  assert.ok(eventTypes.includes('PAYMENT_STATUS_CHANGED'));
  assert.ok(eventTypes.includes('STATUS_CHANGED'));
  assert.ok(eventTypes.includes('PAYMENT_VERIFIED'));
  for (const type of ['PAYMENT_STATUS_CHANGED', 'STATUS_CHANGED', 'PAYMENT_VERIFIED']) {
    const ev = events.find((e) => e.type === type);
    assert.equal(ev?.actorType, 'SYSTEM');
  }

  assert.ok(sent.some((m) => m.text.includes('تم تأكيد الدفع')));
  assert.ok(admin.length > 0 && admin[admin.length - 1].includes('تحقق تلقائي'));
}

async function testMismatchNeedsReview() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder();
  await linkChat(order.id, '4001');
  const { deps, sent, admin } = fakeDeps({ runOcr: async () => ({ text: BAD_TEXT, confidence: 88 }) });
  const result = await handleTelegramUpdate(photoUpdate('4001', 401), deps);
  assert.deepEqual(result, { handled: true, action: 'needs_review' });

  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.paymentStatus, 'UNDER_VERIFICATION');
  assert.equal(orderRow?.status, 'AWAITING_PAYMENT');

  const submission = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: 'tg:4001:401' },
  });
  assert.equal(submission?.status, 'UNDER_VERIFICATION');
  assert.equal(submission?.autoVerified, false);
  const summary = submission?.ocrSummary as Record<string, any>;
  assert.deepEqual(summary.checks, { amount: false, recipient: true, date: true });
  assert.deepEqual(summary.reasons, ['AMOUNT_MISMATCH']);

  const link = await prisma.telegramOrderLink.findFirst({ where: { orderId: order.id }, orderBy: { createdAt: 'desc' } });
  assert.equal(link?.state, 'NEEDS_REVIEW');

  const notification = await prisma.notification.findUnique({
    where: { dedupeKey: `payment-verification:${order.id}:UNDER_VERIFICATION` },
  });
  assert.equal(notification?.type, 'PAYMENT_VERIFICATION_REQUIRED');
  assert.ok(admin.some((t) => t.includes('محتاج تأكيد يدوي')));
  assert.ok(!sent.some((m) => m.text.includes('تم تأكيد الدفع')));
  assert.ok(sent.some((m) => m.text.includes('هيراجع التحويل')));
}

async function testDuplicateUpdateIdempotency() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder();
  await linkChat(order.id, '5001');
  const { deps, sent, admin } = fakeDeps({ runOcr: async () => ({ text: BAD_TEXT, confidence: 80 }) });
  const first = await handleTelegramUpdate(photoUpdate('5001', 301), deps);
  assert.equal(first.action, 'needs_review');
  const sentCount = sent.length;
  const second = await handleTelegramUpdate(photoUpdate('5001', 301), deps);
  assert.equal(second.action, 'duplicate');
  const count = await prisma.paymentSubmission.count({ where: { orderId: order.id } });
  assert.equal(count, 1);
  assert.equal(sent.length, sentCount);
  assert.equal(admin.length, 1);
}

async function testOcrFailureFallback() {
  const order = await makeOrder();
  await linkChat(order.id, '6001');
  const { deps, admin } = fakeDeps({
    runOcr: async () => {
      throw new Error('engine boom');
    },
  });
  const result = await handleTelegramUpdate(photoUpdate('6001', 601), deps);
  assert.deepEqual(result, { handled: true, action: 'needs_review' });
  const submission = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: 'tg:6001:601' },
  });
  assert.equal(submission?.status, 'UNDER_VERIFICATION');
  const summary = submission?.ocrSummary as Record<string, any>;
  assert.equal(summary.ocrFailed, true);
  assert.equal(summary.decision, 'NEEDS_REVIEW');
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.paymentStatus, 'UNDER_VERIFICATION');
  assert.ok(admin.some((t) => t.includes('تعذر قراءة الصورة')));
}

async function testResubmissionAfterNeedsReview() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder();
  await linkChat(order.id, '7001');
  let call = 0;
  const { deps } = fakeDeps({
    runOcr: async () => {
      call += 1;
      return call === 1 ? { text: BAD_TEXT, confidence: 80 } : { text: GOOD_TEXT, confidence: 92 };
    },
  });
  const first = await handleTelegramUpdate(photoUpdate('7001', 401), deps);
  assert.equal(first.action, 'needs_review');
  const second = await handleTelegramUpdate(photoUpdate('7001', 402), deps);
  assert.equal(second.action, 'auto_verified');

  const oldest = await prisma.paymentSubmission.findUnique({ where: { telegramUpdateKey: 'tg:7001:401' } });
  assert.equal(oldest?.status, 'SUPERSEDED');
  const newest = await prisma.paymentSubmission.findUnique({ where: { telegramUpdateKey: 'tg:7001:402' } });
  assert.equal(newest?.status, 'VERIFIED');
  assert.equal(newest?.autoVerified, true);
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.paymentStatus, 'PAID');
  assert.equal(orderRow?.status, 'CONFIRMED');
}

async function testPriorManualRejectionBlocksAutoVerify() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder({ paymentStatus: 'REJECTED' });
  await prisma.paymentSubmission.create({
    data: {
      orderId: order.id,
      status: 'REJECTED',
      method: 'INSTAPAY',
      amount: 1500,
      rejectionReason: 'قديم',
    },
  });
  await linkChat(order.id, '8001');
  const { deps } = fakeDeps();
  const result = await handleTelegramUpdate(photoUpdate('8001', 801), deps);
  assert.deepEqual(result, { handled: true, action: 'needs_review' });
  const newest = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: 'tg:8001:801' },
  });
  assert.equal(newest?.status, 'UNDER_VERIFICATION');
  assert.equal(newest?.autoVerified, false);
  const summary = newest?.ocrSummary as Record<string, any>;
  assert.deepEqual(summary.checks, { amount: true, recipient: true, date: true });
  assert.equal(summary.forcedReview, true);
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.notEqual(orderRow?.paymentStatus, 'PAID');
  assert.equal(orderRow?.paymentStatus, 'UNDER_VERIFICATION');
}

async function testDelayedOcrDiscardedAfterCancellation() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder();
  await linkChat(order.id, '9001');
  const { deps, sent } = fakeDeps({
    runOcr: async () => {
      await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
      return { text: GOOD_TEXT, confidence: 90 };
    },
  });
  const result = await handleTelegramUpdate(photoUpdate('9001', 901), deps);
  assert.deepEqual(result, { handled: true, action: 'discarded' });
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.status, 'CANCELLED');
  assert.notEqual(orderRow?.paymentStatus, 'PAID');
  const submission = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: 'tg:9001:901' },
  });
  assert.equal(submission?.status, 'PAYMENT_SUBMITTED');
  const verifiedNotifications = await prisma.notification.count({
    where: { relatedOrderId: order.id, type: 'PAYMENT_VERIFIED' },
  });
  assert.equal(verifiedNotifications, 0);
  assert.ok(!sent.some((m) => m.text.includes('تم تأكيد الدفع')));
}

async function testDelayedOcrDiscardedWhenSuperseded() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';
  const order = await makeOrder();
  await linkChat(order.id, '9101');
  const { deps } = fakeDeps({
    runOcr: async () => {
      await prisma.paymentSubmission.create({
        data: {
          orderId: order.id,
          method: 'INSTAPAY',
          amount: order.total,
          status: 'PAYMENT_SUBMITTED',
          createdAt: new Date(Date.now() + 60_000),
        },
      });
      return { text: GOOD_TEXT, confidence: 90 };
    },
  });
  const result = await handleTelegramUpdate(photoUpdate('9101', 911), deps);
  assert.deepEqual(result, { handled: true, action: 'discarded' });
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.notEqual(orderRow?.paymentStatus, 'PAID');
  const older = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: 'tg:9101:911' },
  });
  assert.notEqual(older?.status, 'VERIFIED');
  assert.equal(older?.status, 'PAYMENT_SUBMITTED');
}

async function testInvalidImage() {
  const order = await makeOrder();
  await linkChat(order.id, '9201');
  const { deps, sent } = fakeDeps({
    downloadFile: async () => Buffer.from('not-an-image'),
  });
  const result = await handleTelegramUpdate(photoUpdate('9201', 921), deps);
  assert.deepEqual(result, { handled: true, action: 'invalid_image' });
  const count = await prisma.paymentSubmission.count({ where: { orderId: order.id } });
  assert.equal(count, 0);
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.paymentStatus, 'UNPAID');
  assert.ok(sent.some((m) => m.text.includes('مش قادر أقرأ الصورة')));
}

async function testManualSyncPaidAndRejected() {
  let admin = await prisma.adminUser.findFirst({ select: { id: true } });
  if (!admin) {
    const created = await prisma.adminUser.create({
      data: {
        email: `test-admin-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`,
        name: 'Test Admin',
        passwordHash: 'not-a-real-hash',
        role: 'OWNER',
        active: true,
      },
      select: { id: true },
    });
    createdAdminIds.push(created.id);
    admin = created;
  }

  // PAID
  const paidOrder = await makeOrder();
  await linkChat(paidOrder.id, '1201');
  const paidSubmission = await prisma.paymentSubmission.create({
    data: {
      orderId: paidOrder.id,
      method: 'INSTAPAY',
      amount: paidOrder.total,
      status: 'UNDER_VERIFICATION',
    },
  });
  const paidDeps = fakeDeps();
  await syncManualPaymentDecision(paidOrder.id, 'PAID', {
    adminId: admin.id,
    previousPaymentStatus: 'UNDER_VERIFICATION',
    deps: paidDeps.deps,
  });
  assert.ok(paidDeps.sent.some((m) => m.text.includes('تم تأكيد الدفع')));
  const paidRow = await prisma.paymentSubmission.findUnique({ where: { id: paidSubmission.id } });
  assert.equal(paidRow?.status, 'VERIFIED');
  assert.equal(paidRow?.verifiedById, admin.id);

  // REJECTED
  const rejectedOrder = await makeOrder();
  await linkChat(rejectedOrder.id, '1202');
  const rejectedSubmission = await prisma.paymentSubmission.create({
    data: {
      orderId: rejectedOrder.id,
      method: 'INSTAPAY',
      amount: rejectedOrder.total,
      status: 'UNDER_VERIFICATION',
    },
  });
  const rejectedDeps = fakeDeps();
  await syncManualPaymentDecision(rejectedOrder.id, 'REJECTED', {
    reason: 'الصورة مش واضحة',
    adminId: admin.id,
    previousPaymentStatus: 'UNDER_VERIFICATION',
    deps: rejectedDeps.deps,
  });
  const rejectedRow = await prisma.paymentSubmission.findUnique({ where: { id: rejectedSubmission.id } });
  assert.equal(rejectedRow?.status, 'REJECTED');
  assert.equal(rejectedRow?.rejectionReason, 'الصورة مش واضحة');
  const rejectedLink = await prisma.telegramOrderLink.findFirst({
    where: { orderId: rejectedOrder.id },
    orderBy: { createdAt: 'desc' },
  });
  assert.equal(rejectedLink?.state, 'NEEDS_REVIEW');
  assert.ok(rejectedDeps.sent.some((m) => m.text.includes('تم رفض') && m.text.includes('الصورة مش واضحة')));

  // No linked chat -> resolves without send/throw
  const unlinkedOrder = await makeOrder();
  await prisma.paymentSubmission.create({
    data: {
      orderId: unlinkedOrder.id,
      method: 'INSTAPAY',
      amount: unlinkedOrder.total,
      status: 'UNDER_VERIFICATION',
    },
  });
  const unlinkedDeps = fakeDeps();
  await syncManualPaymentDecision(unlinkedOrder.id, 'PAID', {
    adminId: admin.id,
    previousPaymentStatus: 'UNDER_VERIFICATION',
    deps: unlinkedDeps.deps,
  });
  assert.equal(unlinkedDeps.sent.length, 0);
}

async function testVerifyWebSubmission() {
  process.env.INSTAPAY_URL = 'ahmed@instapay';

  // Auto-verify
  const order = await makeOrder({ paymentStatus: 'PAYMENT_SUBMITTED' });
  const media = await prisma.mediaAsset.create({
    data: {
      url: `data:image/png;base64,${PNG.toString('base64')}`,
      filename: 'web-proof.png',
      mimeType: 'image/png',
      sizeBytes: PNG.length,
      folder: 'payment-proofs',
      alt: `إثبات دفع ${order.number}`,
    },
  });
  createdMediaIds.push(media.id);
  const submission = await prisma.paymentSubmission.create({
    data: {
      orderId: order.id,
      source: 'WEB',
      method: 'INSTAPAY',
      amount: order.total,
      status: 'PAYMENT_SUBMITTED',
      proofMediaId: media.id,
    },
  });
  const link = await getOrCreateOrderTelegramLink(order.id, { now: () => NOW });
  await prisma.telegramOrderLink.update({
    where: { token: link.token },
    data: { chatId: '1301', state: 'LINKED', linkedAt: NOW },
  });
  const webDeps = fakeDeps();
  const result = await verifyWebSubmission(submission.id, webDeps.deps);
  assert.deepEqual(result, { decision: 'AUTO_VERIFY', paymentStatus: 'PAID' });
  const orderRow = await prisma.order.findUnique({ where: { id: order.id } });
  assert.equal(orderRow?.paymentStatus, 'PAID');
  assert.equal(orderRow?.status, 'CONFIRMED');
  assert.ok(webDeps.sent.some((m) => m.chatId === '1301' && m.text.includes('تم تأكيد الدفع')));

  // Reference-only -> skipped, OCR not called
  const refOrder = await makeOrder({ paymentStatus: 'PAYMENT_SUBMITTED' });
  const refSubmission = await prisma.paymentSubmission.create({
    data: {
      orderId: refOrder.id,
      source: 'WEB',
      method: 'INSTAPAY',
      amount: refOrder.total,
      status: 'PAYMENT_SUBMITTED',
      reference: 'REF-123',
      proofMediaId: null,
    },
  });
  let ocrCalled = false;
  const skipDeps = fakeDeps({
    runOcr: async () => {
      ocrCalled = true;
      return { text: GOOD_TEXT, confidence: 90 };
    },
  });
  const skipped = await verifyWebSubmission(refSubmission.id, skipDeps.deps);
  assert.deepEqual(skipped, { decision: 'SKIPPED', paymentStatus: 'PAYMENT_SUBMITTED' });
  assert.equal(ocrCalled, false);
  const refOrderRow = await prisma.order.findUnique({ where: { id: refOrder.id } });
  assert.equal(refOrderRow?.paymentStatus, 'PAYMENT_SUBMITTED');
  assert.equal(refOrderRow?.status, 'AWAITING_PAYMENT');
}

async function main() {
  requireIsolatedTestDatabase();
  try {
    await testLinkLifecycle();
    await testStartBinding();
    await testPhotoAutoVerify();
    await testMismatchNeedsReview();
    await testDuplicateUpdateIdempotency();
    await testOcrFailureFallback();
    await testResubmissionAfterNeedsReview();
    await testPriorManualRejectionBlocksAutoVerify();
    await testDelayedOcrDiscardedAfterCancellation();
    await testDelayedOcrDiscardedWhenSuperseded();
    await testInvalidImage();
    await testManualSyncPaidAndRejected();
    await testVerifyWebSubmission();
    console.log('payment-telegram-service.test.ts: all assertions passed');
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
