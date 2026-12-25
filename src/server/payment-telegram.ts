import { prisma } from '@/lib/db';

import crypto from 'node:crypto';

import { TELEGRAM_LINK_TTL_MS, generateTelegramLinkToken, telegramUpdateKey, escapeTelegramHtml, isValidTelegramLinkToken } from '@/lib/payment-telegram';

import { evaluatePaymentReceipt } from '@/lib/payment-ocr';

import { instapayHandle } from '@/lib/instapay';

import { validateImageBuffer, sanitizeUploadFilename } from '@/lib/image-validation';

import { rateLimit } from '@/lib/rate-limit';

import { getSetting, DEFAULT_FINANCE } from '@/server/settings';

import { dec, roundMoney } from '@/lib/decimal';

import { canTransition, fulfillmentForStatus } from '@/lib/order-status';

import { createNotification, notifyPaymentSubmitted, notifyPaymentVerificationRequired } from '@/server/notifications';

import { dispatchAutomationTrigger } from '@/server/automations';

import { sendTelegramMessage, notifyAdminTelegram, getTelegramFile, downloadTelegramFile } from '@/server/telegram';

import { runOcrImage } from '@/server/ocr';



export type PaymentTelegramDeps = {

  now?: () => Date;

  runOcr?: (buffer: Buffer) => Promise<{ text: string; confidence: number }>;

  sendMessage?: (chatId: string, text: string, options?: { replyMarkup?: Record<string, unknown> }) => Promise<boolean>;

  getFile?: (fileId: string) => Promise<{ filePath: string; fileSize?: number | null } | null>;

  downloadFile?: (filePath: string) => Promise<Buffer | null>;

  notifyAdmin?: (text: string, orderId?: string) => Promise<void>;

  /** Set false in tests to keep notifications in-app without external push delivery. */
  pushNotifications?: boolean;

};



export type TelegramOcrSummary = {

  decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW';

  checks: { amount: boolean; recipient: boolean; date: boolean };

  reasons: string[];

  extracted: { amount: number | null; date: string | null; reference: string | null };

  confidence: number;

  forcedReview: boolean;

  ocrFailed: boolean;

};



export type TelegramUpdateAction =

  | 'ignored' | 'linked' | 'chat_mismatch' | 'invalid_token' | 'guided' | 'no_order'

  | 'duplicate' | 'invalid_image' | 'rate_limited' | 'auto_verified' | 'needs_review'

  | 'discarded' | 'error';



function nowOf(deps?: PaymentTelegramDeps): Date {

  return (deps?.now ? deps.now() : new Date());

}



function defaultDeps(overrides?: PaymentTelegramDeps): Required<Pick<PaymentTelegramDeps, 'now' | 'runOcr' | 'sendMessage' | 'getFile' | 'downloadFile' | 'notifyAdmin'>> & PaymentTelegramDeps {

  return {

    now: overrides?.now || (() => new Date()),

    runOcr: overrides?.runOcr || runOcrImage,

    sendMessage: overrides?.sendMessage || sendTelegramMessage,

    getFile: overrides?.getFile || getTelegramFile,

    downloadFile: overrides?.downloadFile || ((p: string) => downloadTelegramFile(p, { maxBytes: 4 * 1024 * 1024 })),

    notifyAdmin: overrides?.notifyAdmin || notifyAdminTelegram,

    ...overrides,

  };

}



export async function getOrCreateOrderTelegramLink(orderId: string, options?: { now?: () => Date }) {

  const now = (options?.now ? options.now() : new Date());

  const existing = await prisma.telegramOrderLink.findFirst({

    where: { orderId, expiresAt: { gt: now } },

    orderBy: { createdAt: 'desc' },

  });

  if (existing) {

    return { token: existing.token, expiresAt: existing.expiresAt, state: existing.state, chatId: existing.chatId };

  }

  const token = generateTelegramLinkToken();

  const created = await prisma.telegramOrderLink.create({

    data: { token, orderId, expiresAt: new Date(now.getTime() + TELEGRAM_LINK_TTL_MS), state: 'PENDING' },

  });

  return { token: created.token, expiresAt: created.expiresAt, state: created.state, chatId: created.chatId };

}



type ApplyParams = {

  submissionId: string;

  linkId?: string | null;

  chatId?: string | null;

  sendCustomerOnNeedsReview: boolean;

  evaluation: ReturnType<typeof evaluatePaymentReceipt>;

  ocrFailed: boolean;

  forcedReview: boolean;

  confidence: number;

  now: Date;

  deps: ReturnType<typeof defaultDeps>;

};



async function applyOcrOutcome(params: ApplyParams): Promise<{ applied: boolean; decision?: 'AUTO_VERIFY' | 'NEEDS_REVIEW'; paymentStatus?: string; order?: any; previousPaymentStatus?: string; linkId?: string | null; chatId?: string | null }> {

  const { submissionId, linkId, chatId, sendCustomerOnNeedsReview, evaluation, ocrFailed, forcedReview, confidence, now, deps } = params;



  // Pre-check prior rejection for auto downgrade (will re-check in tx)

  let decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW' = (forcedReview || ocrFailed) ? 'NEEDS_REVIEW' : evaluation.decision;



  const txResult = await prisma.$transaction(async (tx: any) => {

    const sub = await tx.paymentSubmission.findUnique({ where: { id: submissionId }, include: { order: { include: { items: true } } } });

    if (!sub || sub.status !== 'PAYMENT_SUBMITTED') return { applied: false as const };

    const latest = await tx.paymentSubmission.findFirst({

      where: { orderId: sub.orderId, status: { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] } },

      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],

    });

    if (!latest || latest.id !== sub.id) return { applied: false as const };



    const order = await tx.order.findUnique({ where: { id: sub.orderId }, include: { items: true } });

    if (!order) return { applied: false as const };

    if (!['UNPAID', 'PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'].includes(order.paymentStatus)) return { applied: false as const };

    if (['CANCELLED', 'REFUNDED'].includes(order.status)) return { applied: false as const };



    let finalDecision = decision;

    let forced = forcedReview;

    if (finalDecision === 'AUTO_VERIFY') {

      if (order.paymentStatus === 'REJECTED') { finalDecision = 'NEEDS_REVIEW'; forced = true; }

      else {

        const rejCount = await tx.paymentSubmission.count({ where: { orderId: order.id, status: 'REJECTED' } });

        if (rejCount > 0) { finalDecision = 'NEEDS_REVIEW'; forced = true; }

      }

    }



    const summary: TelegramOcrSummary = {

      decision: finalDecision,

      checks: evaluation.checks,

      reasons: evaluation.reasons,

      extracted: evaluation.extracted,

      confidence,

      forcedReview: forced,

      ocrFailed,

    };



    if (finalDecision === 'AUTO_VERIFY') {

      await tx.paymentSubmission.update({

        where: { id: sub.id },

        data: {

          status: 'VERIFIED',

          verifiedAt: now,

          autoVerified: true,

          ocrSummary: summary as any,

          reference: evaluation.extracted.reference || sub.reference || null,

          note: 'تم التحقق تلقائيًا عبر OCR',

        },

      });

      const finance = await getSetting<typeof DEFAULT_FINANCE>('finance');

      const percent = Number(finance.paymentFeePercent || 0);

      const fixed = Number(finance.paymentFeeFixed || 0);

      let paymentFee = order.paymentFee;

      if (paymentFee === null || paymentFee === undefined) {

        const fee = roundMoney(dec(order.total).times(percent).div(100).plus(fixed));

        paymentFee = fee.isNegative() ? dec(0) : fee;

      }

      const updateData: any = {

        paymentStatus: 'PAID',

        paymentVerifiedAt: now,

        paymentRef: order.paymentRef || evaluation.extracted.reference || null,

        collectedAt: order.collectedAt ?? now,

        paymentFee,

      };

      let newStatus = order.status;

      if (['AWAITING_PAYMENT', 'PLACED'].includes(order.status) && canTransition(order.status, 'CONFIRMED')) {

        newStatus = 'CONFIRMED';

        updateData.status = 'CONFIRMED';

        const mapped = fulfillmentForStatus('CONFIRMED');

        if (mapped) updateData.fulfillmentStatus = mapped;

      }

      await tx.order.update({ where: { id: order.id }, data: updateData });



      await tx.orderEvent.create({

        data: { orderId: order.id, type: 'PAYMENT_STATUS_CHANGED', previousValue: order.paymentStatus, newValue: 'PAID', visibility: 'CUSTOMER', actorType: 'SYSTEM', adminId: null },

      });

      if (newStatus !== order.status) {

        await tx.orderEvent.create({

          data: { orderId: order.id, type: 'STATUS_CHANGED', fromStatus: order.status, toStatus: newStatus, visibility: 'CUSTOMER', actorType: 'SYSTEM', adminId: null },

        });

      }

      if (order.status === 'AWAITING_PAYMENT') {

        await tx.orderEvent.create({

          data: { orderId: order.id, type: 'PAYMENT_VERIFIED', note: 'تم التحقق تلقائيًا من التحويل عبر OCR', visibility: 'CUSTOMER', actorType: 'SYSTEM', adminId: null },

        });

      }

      if (linkId) {

        await tx.telegramOrderLink.update({ where: { id: linkId }, data: { state: 'AUTO_VERIFIED' } });

      }

      return { applied: true as const, decision: 'AUTO_VERIFY' as const, order: { ...order, ...updateData, status: newStatus, paymentStatus: 'PAID', items: order.items }, previousPaymentStatus: order.paymentStatus, linkId, chatId };

    }



    // NEEDS_REVIEW

    await tx.paymentSubmission.update({

      where: { id: sub.id },

      data: {

        status: 'UNDER_VERIFICATION',

        ocrSummary: summary as any,

        reference: evaluation.extracted.reference || sub.reference || null,

        note: ocrFailed ? 'تعذر قراءة إثبات الدفع — يحتاج مراجعة' : 'التحقق الآلي لم يطابق كل الشروط — يحتاج مراجعة',

      },

    });

    if (['PAYMENT_SUBMITTED', 'UNPAID'].includes(order.paymentStatus)) {

      await tx.order.update({ where: { id: order.id }, data: { paymentStatus: 'UNDER_VERIFICATION' } });

    }

    await tx.orderEvent.create({

      data: { orderId: order.id, type: 'PAYMENT_STATUS_CHANGED', previousValue: order.paymentStatus, newValue: 'UNDER_VERIFICATION', note: ocrFailed ? 'تعذر قراءة إثبات الدفع — يحتاج مراجعة' : 'التحقق الآلي لم يطابق كل الشروط — يحتاج مراجعة', visibility: 'CUSTOMER', actorType: 'SYSTEM', adminId: null },

    });

    if (linkId) {

      await tx.telegramOrderLink.update({ where: { id: linkId }, data: { state: 'NEEDS_REVIEW' } });

    }

    return { applied: true as const, decision: 'NEEDS_REVIEW' as const, order: { ...order, paymentStatus: 'UNDER_VERIFICATION', items: order.items }, previousPaymentStatus: order.paymentStatus, linkId, chatId };

  }, { timeout: 30000 });



  if (!txResult.applied) {

    console.warn('discarded stale OCR result', submissionId);

    return { applied: false };

  }



  const order = txResult.order;

  const previousPaymentStatus = txResult.previousPaymentStatus!;



  if (txResult.decision === 'AUTO_VERIFY') {

    if (previousPaymentStatus !== 'PAID') {

      await createNotification({

        type: 'PAYMENT_VERIFIED',

        category: 'payments',

        title: `تم تأكيد الدفع — ${order.number}`,

        body: `تم توثيق دفع الطلب ${order.number} بمبلغ ${order.total} EGP.`,

        relatedOrderId: order.id,

        dedupeKey: `payment-verified:${order.id}`,

        push: { title: `تم تأكيد الدفع — ${order.number}`, body: `تم توثيق دفع الطلب ${order.number} بمبلغ ${order.total} EGP.`, url: `/admin/orders/${order.id}`, data: { orderId: order.id } },

      }, { push: deps.pushNotifications !== false });

      const automationPayload = {

        orderId: order.id,

        orderNumber: order.number,

        total: Number(order.total) || 0,

        paymentMethod: order.paymentMethod,

        paymentStatus: 'PAID',

        orderStatus: order.status,

        customerId: order.customerId || null,

        items: (order.items || []).map((it: any) => ({ productId: it.productId, size: it.size, qty: it.qty })),

      };

      await dispatchAutomationTrigger('PAYMENT_VERIFIED', `order.payment.verified:${order.id}`, automationPayload);

    }

    if (txResult.chatId) {

      await deps.sendMessage(txResult.chatId, `✅ تم تأكيد الدفع بنجاح — أوردر <b>${escapeTelegramHtml(order.number)}</b> بقى مؤكد وهنبدأ تجهيزه.`);

    }

    await deps.notifyAdmin(`✅ تحقق تلقائي — أوردر ${order.number} — ${order.total} EGP`, order.id);

  } else {

    await notifyPaymentVerificationRequired({ id: order.id, number: order.number, status: 'UNDER_VERIFICATION' }, { push: deps.pushNotifications !== false });

    await deps.notifyAdmin(`⚠️ محتاج تأكيد يدوي — أوردر ${order.number} — ${order.total} EGP\n${ocrFailed ? 'تعذر قراءة الصورة' : (evaluation.reasons.join(', ') || 'مراجعة مطلوبة')}`, order.id);

    if (sendCustomerOnNeedsReview && txResult.chatId) {

      await deps.sendMessage(txResult.chatId, '📸 استلمنا سكرين التحويل. التحقق الآلي مش مطابق 100%، فريق SNAKE هيراجع التحويل ويأكد الدفع قريبًا.');

    }

  }



  return { applied: true, decision: txResult.decision, paymentStatus: txResult.decision === 'AUTO_VERIFY' ? 'PAID' : 'UNDER_VERIFICATION' };

}



export async function handleTelegramUpdate(update: unknown, deps?: PaymentTelegramDeps) {

  const d = defaultDeps(deps);

  const now = d.now();

  // parse

  const { parseTelegramUpdate } = await import('@/lib/payment-telegram');

  const event = parseTelegramUpdate(update);



  if (event.kind === 'ignore') return { handled: true, action: 'ignored' as const };



  const chatId = event.chatId;



  if (event.kind === 'start') {

    const token = event.token;

    if (!token || !isValidTelegramLinkToken(token)) {

      // invalid token path: find link? none

      if (token === null) {

        // could be /start with no/invalid payload

      }

      // send invalid message only if link not found? Spec: invalid token sends message

      // We need attempt lookup

    }

    // lookup link

    const link = token ? await prisma.telegramOrderLink.findUnique({ where: { token }, include: { order: true } }) : null;

    const valid = !!link && link.expiresAt > now && link.order && link.order.paymentMethod === 'INSTAPAY' && !['PAID', 'REFUNDED', 'CANCELLED'].includes(link.order.paymentStatus) && !['CANCELLED', 'REFUNDED'].includes(link.order.status);

    if (!link || !valid) {

      await d.sendMessage(chatId, '❌ الرابط ده مش صالح أو الأوردر خلاص اتقفل. ارجع لصفحة الأوردر وهات رابط جديد.');

      return { handled: true, action: 'invalid_token' as const };

    }

    if (link.chatId && link.chatId !== chatId) {

      await d.sendMessage(chatId, '⚠️ الرابط ده مستخدم من حساب تاني. افتح صفحة الأوردر وهات رابط جديد.');

      return { handled: true, action: 'chat_mismatch' as const };

    }

    await prisma.telegramOrderLink.update({

      where: { id: link.id },

      data: { chatId, state: link.state === 'PENDING' ? 'LINKED' : link.state, linkedAt: link.linkedAt ?? now },

    });

    const total = Number(link.order.total);

    await d.sendMessage(chatId, `أهلاً 👋\nأوردر <b>${escapeTelegramHtml(link.order.number)}</b> بمبلغ <b>${total} EGP</b>.\nحوّل المبلغ على إنستاباي وبعدين ابعت سكرين التحويل هنا ✅`);

    return { handled: true, action: 'linked' as const };

  }



  if (event.kind === 'text' || event.kind === 'other') {

    // find linked order for chat

    const link = await prisma.telegramOrderLink.findFirst({

      where: { chatId, expiresAt: { gt: now } },

      orderBy: { updatedAt: 'desc' },

      include: { order: true },

    });

    const eligible = !!link && link.order && link.order.paymentMethod === 'INSTAPAY' && !['CANCELLED', 'REFUNDED'].includes(link.order.status) && !['PAID', 'REFUNDED'].includes(link.order.paymentStatus);

    if (eligible) {

      await d.sendMessage(chatId, '📸 ابعت صورة سكرين التحويل من إنستاباي هنا (JPG / PNG وبحد أقصى 4MB).');

    } else {

      await d.sendMessage(chatId, 'افتح صفحة الأوردر واضغط على زر تيليجرام الأول عشان نربط الأوردر بالمحادثة.');

    }

    return { handled: true, action: 'guided' as const };

  }



  // photo

  const rl = await rateLimit(`telegram-proof:${chatId}`, 10, 600);

  if (!rl.allowed) {

    await d.sendMessage(chatId, '⏳ بعت صور كتير، استنى شوية وجرب تاني.');

    return { handled: true, action: 'rate_limited' as const };

  }



  const link = await prisma.telegramOrderLink.findFirst({

    where: { chatId, expiresAt: { gt: now } },

    orderBy: { updatedAt: 'desc' },

    include: { order: { include: { items: true } } },

  });

  const eligible = !!link && !!link.order && link.order.paymentMethod === 'INSTAPAY' && !['CANCELLED', 'REFUNDED'].includes(link.order.status) && !['PAID', 'REFUNDED'].includes(link.order.paymentStatus);

  if (!eligible) {

    await d.sendMessage(chatId, 'مفيش أوردر مفتوح مرتبط بالمحادثة دي. افتح صفحة الأوردر من الموقع واضغط زر تيليجرام.');

    return { handled: true, action: 'no_order' as const };

  }

  const order = link!.order!;



  const key = telegramUpdateKey(chatId, event.messageId);

  const existingSub = await prisma.paymentSubmission.findUnique({ where: { telegramUpdateKey: key } });

  if (existingSub) {

    return { handled: true, action: 'duplicate' as const };

  }



  const file = await d.getFile(event.fileId);

  if (!file) {

    await d.sendMessage(chatId, '❌ مش قادر أوصل للصورة، ابعت السكرين تاني.');

    return { handled: true, action: 'invalid_image' as const };

  }

  const buffer = await d.downloadFile(file.filePath);

  const validation = buffer ? validateImageBuffer(buffer, null, { maxBytes: 4 * 1024 * 1024 }) : { ok: false as const, error: 'x' };

  if (!buffer || !validation.ok) {

    await d.sendMessage(chatId, '❌ مش قادر أقرأ الصورة. ابعت سكرين التحويل كصورة واضحة JPG أو PNG (بحد أقصى 4MB).');

    return { handled: true, action: 'invalid_image' as const };

  }



  const priorPaymentStatus = order.paymentStatus;

  const hadPriorRejection = order.paymentStatus === 'REJECTED' || (await prisma.paymentSubmission.count({ where: { orderId: order.id, status: 'REJECTED' } })) > 0;



  // transaction create

  let submissionId: string;

  let linkId: string = link!.id;

  try {

    const result = await prisma.$transaction(async (tx: any) => {

      const media = await tx.mediaAsset.create({

        data: {

          url: `data:${(validation as any).mime};base64,${buffer.toString('base64')}`,

          filename: sanitizeUploadFilename(`telegram-proof-${event.messageId}.jpg`, 'telegram-proof'),

          mimeType: (validation as any).mime,

          sizeBytes: buffer.length,

          folder: 'payment-proofs',

          alt: `إثبات دفع ${order.number}`,

        },

      });

      // supersede older pending

      await tx.paymentSubmission.updateMany({

        where: { orderId: order.id, status: { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] } },

        data: { status: 'SUPERSEDED' },

      });

      const sub = await tx.paymentSubmission.create({

        data: {

          orderId: order.id,

          method: 'INSTAPAY',

          proofMediaId: media.id,

          amount: order.total,

          status: 'PAYMENT_SUBMITTED',

          note: 'مستلم عبر تليجرام',

          source: 'TELEGRAM',

          telegramChatId: chatId,

          telegramMessageId: String(event.messageId),

          telegramUpdateKey: key,

        },

      });

      if (['UNPAID', 'REJECTED', 'FAILED'].includes(order.paymentStatus)) {

        await tx.order.update({ where: { id: order.id }, data: { paymentStatus: 'PAYMENT_SUBMITTED' } });

      }

      await tx.orderEvent.create({

        data: { orderId: order.id, type: 'PAYMENT_PROOF_SUBMITTED', previousValue: order.paymentStatus, newValue: 'PAYMENT_SUBMITTED', note: 'تم استلام إثبات الدفع عبر تيليجرام', visibility: 'CUSTOMER', actorType: 'CUSTOMER', adminId: null },

      });

      await tx.telegramOrderLink.update({ where: { id: link!.id }, data: { state: 'RECEIVED' } });

      return { submissionId: sub.id, mediaId: media.id };

    }, { timeout: 30000 });

    submissionId = result.submissionId;

  } catch (e: any) {

    if (e?.code === 'P2002') {

      return { handled: true, action: 'duplicate' as const };

    }

    console.error('telegram submission create failed', e instanceof Error ? e.message : 'unknown');

    return { handled: true, action: 'error' as const };

  }



  await notifyPaymentSubmitted({ id: order.id, number: order.number, total: order.total }, { inAppBody: `استلمنا دفع ${order.customerName} عبر InstaPay بمبلغ ${order.total} EGP — إثبات: تيليجرام`, dedupeKey: `payment-submitted:${submissionId}`, push: d.pushNotifications !== false });



  await d.sendMessage(chatId, 'تم استلام الصورة ✅ جاري التحقق من التحويل....');



  // OCR

  let ocrResult: { text: string; confidence: number } = { text: '', confidence: 0 };

  let ocrFailed = false;

  try {

    ocrResult = await d.runOcr(buffer);

  } catch {

    ocrFailed = true;

  }



  const evaluation = evaluatePaymentReceipt({

    text: ocrResult.text,

    orderTotal: Number(order.total),

    orderCreatedAt: order.createdAt,

    now,

    instapayHandle: instapayHandle(),

    recipientName: process.env.INSTAPAY_RECIPIENT_NAME || null,

  });



  const forced = hadPriorRejection || ocrFailed;

  const applyResult = await applyOcrOutcome({

    submissionId,

    linkId,

    chatId,

    sendCustomerOnNeedsReview: true,

    evaluation,

    ocrFailed,

    forcedReview: forced,

    confidence: ocrResult.confidence,

    now,

    deps: d,

  });



  if (!applyResult.applied) {

    return { handled: true, action: 'discarded' as const };

  }

  return { handled: true, action: applyResult.decision === 'AUTO_VERIFY' ? 'auto_verified' : 'needs_review' };

}





export async function verifyWebSubmission(submissionId: string, deps?: PaymentTelegramDeps) {

  const d = defaultDeps(deps);

  const now = d.now();

  const sub = await prisma.paymentSubmission.findUnique({ where: { id: submissionId }, include: { order: { include: { items: true } }, proofMedia: true } });

  if (!sub || sub.status !== 'PAYMENT_SUBMITTED') {

    return { decision: 'SKIPPED' as const, paymentStatus: sub?.order?.paymentStatus || 'PAYMENT_SUBMITTED' };

  }

  const order = sub.order;

  if (!sub.proofMediaId || !sub.proofMedia?.url || !/^data:image\//i.test(sub.proofMedia.url)) {

    return { decision: 'SKIPPED' as const, paymentStatus: order.paymentStatus };

  }

  // decode

  const m = sub.proofMedia.url.match(/^data:image\/[^;]+;base64,(.+)$/i);

  if (!m) return { decision: 'SKIPPED' as const, paymentStatus: order.paymentStatus };

  const buffer = Buffer.from(m[1], 'base64');



  let ocrResult = { text: '', confidence: 0 };

  let ocrFailed = false;

  try {

    ocrResult = await d.runOcr(buffer);

  } catch {

    ocrFailed = true;

  }



  const evaluation = evaluatePaymentReceipt({

    text: ocrResult.text,

    orderTotal: Number(order.total),

    orderCreatedAt: order.createdAt,

    now,

    instapayHandle: instapayHandle(),

    recipientName: process.env.INSTAPAY_RECIPIENT_NAME || null,

  });



  const hadPriorRejection = order.paymentStatus === 'REJECTED' || (await prisma.paymentSubmission.count({ where: { orderId: order.id, status: 'REJECTED', id: { not: sub.id } } })) > 0;



  // link

  const link = await prisma.telegramOrderLink.findFirst({ where: { orderId: order.id, chatId: { not: null } }, orderBy: { updatedAt: 'desc' } });



  const forced = hadPriorRejection || ocrFailed;

  const applyResult = await applyOcrOutcome({

    submissionId: sub.id,

    linkId: link?.id || null,

    chatId: link?.chatId || null,

    sendCustomerOnNeedsReview: false,

    evaluation,

    ocrFailed,

    forcedReview: forced,

    confidence: ocrResult.confidence,

    now,

    deps: d,

  });



  if (!applyResult.applied) {

    return { decision: 'NEEDS_REVIEW' as const, paymentStatus: 'UNDER_VERIFICATION' };

  }

  return { decision: applyResult.decision as 'AUTO_VERIFY' | 'NEEDS_REVIEW', paymentStatus: applyResult.decision === 'AUTO_VERIFY' ? 'PAID' : 'UNDER_VERIFICATION' };

}



export async function syncManualPaymentDecision(orderId: string, paymentStatus: 'PAID' | 'REJECTED', options?: { adminId?: string | null; reason?: string | null; previousPaymentStatus?: string | null; deps?: PaymentTelegramDeps }) {

  const d = defaultDeps(options?.deps);

  const now = d.now();

  try {

    const order = await prisma.order.findUnique({ where: { id: orderId } });

    if (!order) return;

    const link = await prisma.telegramOrderLink.findFirst({ where: { orderId, chatId: { not: null } }, orderBy: { updatedAt: 'desc' } });



    await prisma.paymentSubmission.updateMany({

      where: { orderId, status: { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] } },

      data: {

        status: paymentStatus === 'PAID' ? 'VERIFIED' : 'REJECTED',

        verifiedAt: now,

        verifiedById: options?.adminId ?? null,

        rejectionReason: paymentStatus === 'REJECTED' ? (options?.reason?.trim() || 'مرفوض') : null,

      },

    });



    if (paymentStatus === 'REJECTED' && link) {

      await prisma.telegramOrderLink.update({ where: { id: link.id }, data: { state: 'NEEDS_REVIEW' } });

    }



    const previousPaymentStatus = options?.previousPaymentStatus ?? null;

    if (link?.chatId && previousPaymentStatus !== paymentStatus) {

      if (paymentStatus === 'PAID') {

        await d.sendMessage(link.chatId, `✅ تم تأكيد الدفع بنجاح — أوردر <b>${escapeTelegramHtml(order.number)}</b> بقى مؤكد وهنبدأ تجهيزه.`);

      } else {

        const reason = (options?.reason || '').trim();

        await d.sendMessage(link.chatId, `❌ تم رفض إثبات الدفع — أوردر <b>${escapeTelegramHtml(order.number)}</b>${reason ? `\nالسبب: ${escapeTelegramHtml(reason)}` : ''}\nتقدر تبعت سكرين تحويل جديد هنا أو من صفحة الأوردر.`);

      }

    }

  } catch {

    // never throw

  }

}