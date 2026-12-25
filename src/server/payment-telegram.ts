import { Prisma, type Order, type OrderItem } from '@prisma/client';
import { prisma } from '@/lib/db';
import {
  TELEGRAM_LINK_TTL_MS,
  escapeTelegramHtml,
  generateTelegramLinkToken,
  parseTelegramUpdate,
  telegramUpdateKey,
} from '@/lib/payment-telegram';
import { evaluatePaymentReceipt, type PaymentReceiptEvaluation } from '@/lib/payment-ocr';
import { instapayHandle } from '@/lib/instapay';
import { sanitizeUploadFilename, validateImageBuffer } from '@/lib/image-validation';
import { rateLimit } from '@/lib/rate-limit';
import { canTransition, fulfillmentForStatus } from '@/lib/order-status';
import { dec, roundMoney } from '@/lib/decimal';
import { getSetting, DEFAULT_FINANCE } from '@/server/settings';
import {
  createNotification,
  notifyPaymentSubmitted,
  notifyPaymentVerificationRequired,
} from '@/server/notifications';
import { dispatchAutomationTrigger } from '@/server/automations';
import { runOcrImage } from '@/server/ocr';
import {
  downloadTelegramFile,
  getTelegramFile,
  notifyAdminTelegram,
  sendTelegramMessage,
} from '@/server/telegram';

export type PaymentTelegramDeps = {
  now?: () => Date;
  runOcr?: (buffer: Buffer) => Promise<{ text: string; confidence: number }>;
  sendMessage?: (
    chatId: string,
    text: string,
    options?: { replyMarkup?: Record<string, unknown> },
  ) => Promise<boolean>;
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
  | 'ignored'
  | 'linked'
  | 'chat_mismatch'
  | 'invalid_token'
  | 'guided'
  | 'no_order'
  | 'duplicate'
  | 'invalid_image'
  | 'rate_limited'
  | 'auto_verified'
  | 'needs_review'
  | 'discarded'
  | 'error';

type ResolvedDeps = {
  now: () => Date;
  runOcr: (buffer: Buffer) => Promise<{ text: string; confidence: number }>;
  sendMessage: (
    chatId: string,
    text: string,
    options?: { replyMarkup?: Record<string, unknown> },
  ) => Promise<boolean>;
  getFile: (fileId: string) => Promise<{ filePath: string; fileSize?: number | null } | null>;
  downloadFile: (filePath: string) => Promise<Buffer | null>;
  notifyAdmin: (text: string, orderId?: string) => Promise<void>;
  pushNotifications: boolean;
};

const MAX_PROOF_BYTES = 4 * 1024 * 1024;

function resolveDeps(deps?: PaymentTelegramDeps): ResolvedDeps {
  return {
    now: deps?.now ?? (() => new Date()),
    runOcr: deps?.runOcr ?? runOcrImage,
    sendMessage: deps?.sendMessage ?? sendTelegramMessage,
    getFile: deps?.getFile ?? getTelegramFile,
    downloadFile:
      deps?.downloadFile ??
      ((filePath: string) => downloadTelegramFile(filePath, { maxBytes: MAX_PROOF_BYTES })),
    notifyAdmin: deps?.notifyAdmin ?? notifyAdminTelegram,
    pushNotifications: deps?.pushNotifications !== false,
  };
}

async function safeSend(deps: ResolvedDeps, chatId: string, text: string): Promise<void> {
  try {
    await deps.sendMessage(chatId, text);
  } catch {
    // Never let a Telegram send failure roll back payment state.
  }
}

async function safeNotifyAdmin(deps: ResolvedDeps, text: string, orderId?: string): Promise<void> {
  try {
    await deps.notifyAdmin(text, orderId);
  } catch {
    // Never let an admin Telegram failure roll back payment state.
  }
}

function extensionForMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    default:
      return 'jpg';
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === 'P2002';
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function escapeHtml(value: unknown): string {
  return escapeTelegramHtml(value);
}

export async function getOrCreateOrderTelegramLink(
  orderId: string,
  options?: { now?: () => Date },
): Promise<{ token: string; expiresAt: Date; state: string; chatId: string | null }> {
  const now = options?.now?.() ?? new Date();
  const existing = await prisma.telegramOrderLink.findFirst({
    where: { orderId, expiresAt: { gt: now } },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
  });
  if (existing) {
    return {
      token: existing.token,
      expiresAt: existing.expiresAt,
      state: existing.state,
      chatId: existing.chatId,
    };
  }
  const created = await prisma.telegramOrderLink.create({
    data: {
      token: generateTelegramLinkToken(),
      orderId,
      expiresAt: new Date(now.getTime() + TELEGRAM_LINK_TTL_MS),
      state: 'PENDING',
    },
  });
  return {
    token: created.token,
    expiresAt: created.expiresAt,
    state: created.state,
    chatId: created.chatId,
  };
}

type ActiveChatLink = Prisma.TelegramOrderLinkGetPayload<{ include: { order: true } }>;

async function findEligibleLinkForChat(chatId: string, now: Date): Promise<ActiveChatLink | null> {
  const link = await prisma.telegramOrderLink.findFirst({
    where: { chatId, expiresAt: { gt: now } },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    include: { order: true },
  });
  if (!link) return null;
  const order = link.order;
  if (order.paymentMethod !== 'INSTAPAY') return null;
  if (['CANCELLED', 'REFUNDED'].includes(order.status)) return null;
  if (['PAID', 'REFUNDED'].includes(order.paymentStatus)) return null;
  return link;
}

async function handleStartEvent(
  event: { chatId: string; messageId: number; token: string | null },
  now: Date,
  deps: ResolvedDeps,
): Promise<{ handled: boolean; action: TelegramUpdateAction }> {
  const invalidMessage =
    '❌ الرابط ده مش صالح أو الأوردر خلاص اتقفل. ارجع لصفحة الأوردر وهات رابط جديد.';
  if (!event.token) {
    await safeSend(deps, event.chatId, invalidMessage);
    return { handled: true, action: 'invalid_token' };
  }
  const link = await prisma.telegramOrderLink.findUnique({
    where: { token: event.token },
    include: { order: true },
  });
  const order = link?.order ?? null;
  const invalid =
    !link ||
    !order ||
    link.expiresAt.getTime() <= now.getTime() ||
    order.paymentMethod !== 'INSTAPAY' ||
    ['PAID', 'REFUNDED', 'CANCELLED'].includes(order.status) ||
    ['PAID', 'REFUNDED', 'CANCELLED'].includes(order.paymentStatus);
  if (invalid || !link || !order) {
    await safeSend(deps, event.chatId, invalidMessage);
    return { handled: true, action: 'invalid_token' };
  }

  if (link.chatId && link.chatId !== event.chatId) {
    await safeSend(
      deps,
      event.chatId,
      '⚠️ الرابط ده مستخدم من حساب تاني. افتح صفحة الأوردر وهات رابط جديد.',
    );
    return { handled: true, action: 'chat_mismatch' };
  }

  await prisma.telegramOrderLink.update({
    where: { id: link.id },
    data: {
      chatId: event.chatId,
      state: link.state === 'PENDING' ? 'LINKED' : link.state,
      linkedAt: link.linkedAt ?? now,
    },
  });

  const welcome = `أهلاً 👋\nأوردر <b>${escapeHtml(order.number)}</b> بمبلغ <b>${order.total} EGP</b>.\nحوّل المبلغ على إنستاباي وبعدين ابعت سكرين التحويل هنا ✅`;
  await safeSend(deps, event.chatId, welcome);
  return { handled: true, action: 'linked' };
}

async function handleGuidedEvent(
  chatId: string,
  now: Date,
  deps: ResolvedDeps,
): Promise<{ handled: boolean; action: TelegramUpdateAction }> {
  const link = await findEligibleLinkForChat(chatId, now);
  if (link) {
    await safeSend(
      deps,
      chatId,
      '📸 ابعت صورة سكرين التحويل من إنستاباي هنا (JPG / PNG وبحد أقصى 4MB).',
    );
  } else {
    await safeSend(
      deps,
      chatId,
      'افتح صفحة الأوردر واضغط على زر تيليجرام الأول عشان نربط الأوردر بالمحادثة.',
    );
  }
  return { handled: true, action: 'guided' };
}

type ApplyOcrOutcomeInput = {
  submissionId: string;
  evaluation: PaymentReceiptEvaluation;
  confidence: number;
  ocrFailed: boolean;
  forcedReview: boolean;
  linkId?: string | null;
  chatId?: string | null;
  sendCustomerOnNeedsReview: boolean;
  now: Date;
  deps: ResolvedDeps;
};

type ApplyOcrOutcomeResult =
  | { applied: false }
  | {
      applied: true;
      decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW';
      order: Order & { items: OrderItem[] };
      previousPaymentStatus: string;
      previousStatus: string;
      nextStatus: string;
      linkId: string | null;
      chatId: string | null;
      reasons: string[];
      ocrFailed: boolean;
    };

async function applyOcrOutcome(input: ApplyOcrOutcomeInput): Promise<ApplyOcrOutcomeResult> {
  const {
    submissionId,
    evaluation,
    confidence,
    ocrFailed,
    forcedReview,
    linkId = null,
    chatId = null,
    sendCustomerOnNeedsReview,
    now,
    deps,
  } = input;

  let initialDecision: 'AUTO_VERIFY' | 'NEEDS_REVIEW' = evaluation.decision;
  if (ocrFailed || forcedReview) initialDecision = 'NEEDS_REVIEW';

  let financeSettings: typeof DEFAULT_FINANCE | null = null;
  if (initialDecision === 'AUTO_VERIFY') {
    financeSettings = await getSetting<typeof DEFAULT_FINANCE>('finance');
  }

  const txResult = await prisma.$transaction<ApplyOcrOutcomeResult>(async (tx) => {
    const sub = await tx.paymentSubmission.findUnique({ where: { id: submissionId } });
    if (!sub || sub.status !== 'PAYMENT_SUBMITTED') {
      return { applied: false as const };
    }

    const latestPending = await tx.paymentSubmission.findFirst({
      where: {
        orderId: sub.orderId,
        status: { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    if (!latestPending || latestPending.id !== sub.id) {
      return { applied: false as const };
    }

    const order = await tx.order.findUnique({
      where: { id: sub.orderId },
      include: { items: true },
    });
    if (
      !order ||
      !['UNPAID', 'PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'].includes(order.paymentStatus) ||
      ['CANCELLED', 'REFUNDED'].includes(order.status)
    ) {
      return { applied: false as const };
    }

    let decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW' = initialDecision;
    let summaryForcedReview = forcedReview;

    if (decision === 'AUTO_VERIFY') {
      const priorRejected = await tx.paymentSubmission.count({
        where: { orderId: order.id, status: 'REJECTED' },
      });
      if (priorRejected > 0 || order.paymentStatus === 'REJECTED') {
        decision = 'NEEDS_REVIEW';
        summaryForcedReview = true;
      }
    }

    const safeConfidence = Number.isFinite(confidence) ? confidence : 0;
    const summary: TelegramOcrSummary = {
      decision,
      checks: evaluation.checks,
      reasons: evaluation.reasons,
      extracted: evaluation.extracted,
      confidence: safeConfidence,
      forcedReview: summaryForcedReview,
      ocrFailed,
    };
    const summaryJson = summary as unknown as Prisma.InputJsonValue;

    if (decision === 'AUTO_VERIFY') {
      const reference = evaluation.extracted.reference || sub.reference || null;
      await tx.paymentSubmission.update({
        where: { id: sub.id },
        data: {
          status: 'VERIFIED',
          verifiedAt: now,
          autoVerified: true,
          ocrSummary: summaryJson,
          reference,
          note: 'تم التحقق تلقائيًا عبر OCR',
        },
      });

      let nextStatus = order.status;
      const orderData: Prisma.OrderUncheckedUpdateInput = {
        paymentStatus: 'PAID',
        paymentVerifiedAt: now,
        paymentRef: order.paymentRef || evaluation.extracted.reference || null,
        collectedAt: order.collectedAt ?? now,
      };
      if (order.paymentFee === null) {
        const finance =
          financeSettings ?? (await getSetting<typeof DEFAULT_FINANCE>('finance'));
        const feePercent = dec(String(finance.paymentFeePercent || '0'));
        const feeFixed = dec(String(finance.paymentFeeFixed || '0'));
        const computedFee = roundMoney(dec(order.total).times(feePercent).div(100).plus(feeFixed));
        orderData.paymentFee = computedFee.isNegative() ? dec(0) : computedFee;
      }
      if (['AWAITING_PAYMENT', 'PLACED'].includes(order.status) && canTransition(order.status, 'CONFIRMED')) {
        nextStatus = 'CONFIRMED';
        orderData.status = 'CONFIRMED';
        const mappedFulfillment = fulfillmentForStatus('CONFIRMED');
        if (mappedFulfillment) orderData.fulfillmentStatus = mappedFulfillment;
      }

      const updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: orderData,
        include: { items: true },
      });

      const events: Prisma.OrderEventCreateManyInput[] = [
        {
          orderId: order.id,
          type: 'PAYMENT_STATUS_CHANGED',
          previousValue: order.paymentStatus,
          newValue: 'PAID',
          visibility: 'CUSTOMER',
          actorType: 'SYSTEM',
          adminId: null,
        },
      ];
      if (nextStatus !== order.status) {
        events.push({
          orderId: order.id,
          type: 'STATUS_CHANGED',
          fromStatus: order.status,
          toStatus: nextStatus,
          visibility: 'CUSTOMER',
          actorType: 'SYSTEM',
          adminId: null,
        });
      }
      if (order.status === 'AWAITING_PAYMENT') {
        events.push({
          orderId: order.id,
          type: 'PAYMENT_VERIFIED',
          note: 'تم التحقق تلقائيًا من التحويل عبر OCR',
          visibility: 'CUSTOMER',
          actorType: 'SYSTEM',
          adminId: null,
        });
      }
      await tx.orderEvent.createMany({ data: events });

      if (linkId) {
        await tx.telegramOrderLink.updateMany({
          where: { id: linkId },
          data: { state: 'AUTO_VERIFIED' },
        });
      }

      return {
        applied: true as const,
        decision: 'AUTO_VERIFY' as const,
        order: updatedOrder,
        previousPaymentStatus: order.paymentStatus,
        previousStatus: order.status,
        nextStatus,
        linkId,
        chatId,
        reasons: evaluation.reasons,
        ocrFailed,
      };
    }

    const needsNote = ocrFailed
      ? 'تعذر قراءة إثبات الدفع — يحتاج مراجعة'
      : 'التحقق الآلي لم يطابق كل الشروط — يحتاج مراجعة';
    await tx.paymentSubmission.update({
      where: { id: sub.id },
      data: {
        status: 'UNDER_VERIFICATION',
        ocrSummary: summaryJson,
        reference: evaluation.extracted.reference || sub.reference || null,
        note: needsNote,
      },
    });

    let updatedOrder = order;
    if (['PAYMENT_SUBMITTED', 'UNPAID'].includes(order.paymentStatus)) {
      updatedOrder = await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'UNDER_VERIFICATION' },
        include: { items: true },
      });
    }
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        type: 'PAYMENT_STATUS_CHANGED',
        previousValue: order.paymentStatus,
        newValue: 'UNDER_VERIFICATION',
        note: needsNote,
        visibility: 'CUSTOMER',
        actorType: 'SYSTEM',
        adminId: null,
      },
    });
    if (linkId) {
      await tx.telegramOrderLink.updateMany({
        where: { id: linkId },
        data: { state: 'NEEDS_REVIEW' },
      });
    }

    return {
      applied: true as const,
      decision: 'NEEDS_REVIEW' as const,
      order: updatedOrder,
      previousPaymentStatus: order.paymentStatus,
      previousStatus: order.status,
      nextStatus: updatedOrder.status,
      linkId,
      chatId,
      reasons: evaluation.reasons,
      ocrFailed,
    };
  });

  if (!txResult.applied) {
    console.warn('discarded stale OCR result', submissionId);
    return { applied: false };
  }

  if (txResult.decision === 'AUTO_VERIFY') {
    if (txResult.previousPaymentStatus !== 'PAID') {
      const order = txResult.order;
      await createNotification({
        type: 'PAYMENT_VERIFIED',
        category: 'payments',
        title: `تم تأكيد الدفع — ${order.number}`,
        body: `تم توثيق دفع الطلب ${order.number} بمبلغ ${order.total} EGP.`,
        relatedOrderId: order.id,
        dedupeKey: `payment-verified:${order.id}`,
        push: {
          title: `تم تأكيد الدفع — ${order.number}`,
          body: `تم توثيق دفع الطلب ${order.number} بمبلغ ${order.total} EGP.`,
          url: `/admin/orders/${order.id}`,
          data: { orderId: order.id },
        },
      }, { push: deps.pushNotifications });
      await dispatchAutomationTrigger(
        'PAYMENT_VERIFIED',
        `order.payment.verified:${order.id}`,
        {
          orderId: order.id,
          orderNumber: order.number,
          total: Number(order.total) || 0,
          paymentMethod: order.paymentMethod,
          paymentStatus: 'PAID',
          orderStatus: txResult.nextStatus,
          customerId: order.customerId || null,
          items: order.items.map((it) => ({
            productId: it.productId,
            size: it.size,
            qty: it.qty,
          })),
        },
      );
      if (txResult.chatId) {
        await safeSend(
          deps,
          txResult.chatId,
          `✅ تم تأكيد الدفع بنجاح — أوردر <b>${escapeHtml(order.number)}</b> بقى مؤكد وهنبدأ تجهيزه.`,
        );
      }
      await safeNotifyAdmin(
        deps,
        `✅ تحقق تلقائي — أوردر ${order.number} — ${order.total} EGP`,
        order.id,
      );
    }
  } else {
    const order = txResult.order;
    await notifyPaymentVerificationRequired({
      id: order.id,
      number: order.number,
      status: 'UNDER_VERIFICATION',
    }, { push: deps.pushNotifications });
    const detail = ocrFailed
      ? 'تعذر قراءة الصورة'
      : evaluation.reasons.join(', ') || 'مراجعة مطلوبة';
    await safeNotifyAdmin(
      deps,
      `⚠️ محتاج تأكيد يدوي — أوردر ${order.number} — ${order.total} EGP\n${detail}`,
      order.id,
    );
    if (sendCustomerOnNeedsReview && txResult.chatId) {
      await safeSend(
        deps,
        txResult.chatId,
        '📸 استلمنا سكرين التحويل. التحقق الآلي مش مطابق 100%، فريق SNAKE هيراجع التحويل ويأكد الدفع قريبًا.',
      );
    }
  }

  return txResult;
}

async function handlePhotoEvent(
  event: { chatId: string; messageId: number; fileId: string },
  now: Date,
  deps: ResolvedDeps,
): Promise<{ handled: boolean; action: TelegramUpdateAction }> {
  const { chatId, messageId, fileId } = event;

  const limited = await rateLimit(`telegram-proof:${chatId}`, 10, 600);
  if (!limited.allowed) {
    await safeSend(deps, chatId, '⏳ بعت صور كتير، استنى شوية وجرب تاني.');
    return { handled: true, action: 'rate_limited' };
  }

  const link = await findEligibleLinkForChat(chatId, now);
  if (!link) {
    await safeSend(
      deps,
      chatId,
      'مفيش أوردر مفتوح مرتبط بالمحادثة دي. افتح صفحة الأوردر من الموقع واضغط زر تيليجرام.',
    );
    return { handled: true, action: 'no_order' };
  }
  const order = link.order;

  const key = telegramUpdateKey(chatId, messageId);
  const existing = await prisma.paymentSubmission.findUnique({
    where: { telegramUpdateKey: key },
  });
  if (existing) {
    return { handled: true, action: 'duplicate' };
  }

  const file = await deps.getFile(fileId);
  if (!file) {
    await safeSend(deps, chatId, '❌ مش قادر أوصل للصورة، ابعت السكرين تاني.');
    return { handled: true, action: 'invalid_image' };
  }
  const buffer = await deps.downloadFile(file.filePath);
  if (!buffer) {
    await safeSend(
      deps,
      chatId,
      '❌ مش قادر أقرأ الصورة. ابعت سكرين التحويل كصورة واضحة JPG أو PNG (بحد أقصى 4MB).',
    );
    return { handled: true, action: 'invalid_image' };
  }
  const validation = validateImageBuffer(buffer, null, { maxBytes: MAX_PROOF_BYTES });
  if (!validation.ok) {
    await safeSend(
      deps,
      chatId,
      '❌ مش قادر أقرأ الصورة. ابعت سكرين التحويل كصورة واضحة JPG أو PNG (بحد أقصى 4MB).',
    );
    return { handled: true, action: 'invalid_image' };
  }

  const priorPaymentStatus = order.paymentStatus;
  const hadPriorRejection =
    order.paymentStatus === 'REJECTED' ||
    (await prisma.paymentSubmission.count({
      where: { orderId: order.id, status: 'REJECTED' },
    })) > 0;

  let submission;
  try {
    submission = await prisma.$transaction(async (tx) => {
      const dataUrl = `data:${validation.mime};base64,${buffer.toString('base64')}`;
      const asset = await tx.mediaAsset.create({
        data: {
          url: dataUrl,
          filename: sanitizeUploadFilename(
            `telegram-proof-${messageId}.${extensionForMime(validation.mime)}`,
            'telegram-proof',
          ),
          mimeType: validation.mime,
          sizeBytes: buffer.length,
          folder: 'payment-proofs',
          alt: `إثبات دفع ${order.number}`,
        },
      });
      await tx.paymentSubmission.updateMany({
        where: {
          orderId: order.id,
          status: { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] },
        },
        data: { status: 'SUPERSEDED' },
      });
      const created = await tx.paymentSubmission.create({
        data: {
          orderId: order.id,
          method: 'INSTAPAY',
          proofMediaId: asset.id,
          amount: order.total,
          status: 'PAYMENT_SUBMITTED',
          note: 'مستلم عبر تليجرام',
          source: 'TELEGRAM',
          telegramChatId: chatId,
          telegramMessageId: String(messageId),
          telegramUpdateKey: key,
        },
      });
      if (['UNPAID', 'REJECTED', 'FAILED'].includes(priorPaymentStatus)) {
        await tx.order.update({
          where: { id: order.id },
          data: { paymentStatus: 'PAYMENT_SUBMITTED' },
        });
      }
      await tx.orderEvent.create({
        data: {
          orderId: order.id,
          type: 'PAYMENT_PROOF_SUBMITTED',
          previousValue: priorPaymentStatus,
          newValue: 'PAYMENT_SUBMITTED',
          note: 'تم استلام إثبات الدفع عبر تيليجرام',
          visibility: 'CUSTOMER',
          actorType: 'CUSTOMER',
        },
      });
      await tx.telegramOrderLink.updateMany({
        where: { id: link.id },
        data: { state: 'RECEIVED' },
      });
      return created;
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { handled: true, action: 'duplicate' };
    }
    throw error;
  }

  await notifyPaymentSubmitted(
    { id: order.id, number: order.number, total: order.total },
    {
      inAppBody: `استلمنا دفع ${order.customerName} عبر InstaPay بمبلغ ${order.total} EGP — إثبات: تيليجرام`,
      dedupeKey: `payment-submitted:${submission.id}`,
      push: deps.pushNotifications,
    },
  );

  await safeSend(deps, chatId, 'تم استلام الصورة ✅ جاري التحقق من التحويل...');

  let ocrFailed = false;
  let text = '';
  let confidence = 0;
  try {
    const ocr = await deps.runOcr(buffer);
    text = typeof ocr?.text === 'string' ? ocr.text : '';
    confidence = Number.isFinite(ocr?.confidence) ? ocr.confidence : 0;
  } catch {
    ocrFailed = true;
    text = '';
    confidence = 0;
  }

  const evaluation = evaluatePaymentReceipt({
    text,
    orderTotal: order.total,
    orderCreatedAt: order.createdAt,
    now,
    instapayHandle: instapayHandle(),
    recipientName: process.env.INSTAPAY_RECIPIENT_NAME || null,
  });

  const outcome = await applyOcrOutcome({
    submissionId: submission.id,
    evaluation,
    confidence,
    ocrFailed,
    forcedReview: hadPriorRejection,
    linkId: link.id,
    chatId,
    sendCustomerOnNeedsReview: true,
    now,
    deps,
  });

  if (!outcome.applied) {
    return { handled: true, action: 'discarded' };
  }
  return {
    handled: true,
    action: outcome.decision === 'AUTO_VERIFY' ? 'auto_verified' : 'needs_review',
  };
}

export async function handleTelegramUpdate(
  update: unknown,
  deps?: PaymentTelegramDeps,
): Promise<{ handled: boolean; action: TelegramUpdateAction }> {
  const resolved = resolveDeps(deps);
  try {
    const event = parseTelegramUpdate(update);
    if (event.kind === 'ignore') {
      return { handled: false, action: 'ignored' };
    }
    const now = resolved.now();
    if (event.kind === 'start') {
      return await handleStartEvent(event, now, resolved);
    }
    if (event.kind === 'photo') {
      return await handlePhotoEvent(event, now, resolved);
    }
    return await handleGuidedEvent(event.chatId, now, resolved);
  } catch (error) {
    console.error(
      'telegram payment update failed',
      error instanceof Error ? error.name : 'unknown',
    );
    return { handled: false, action: 'error' };
  }
}

export async function verifyWebSubmission(
  submissionId: string,
  deps?: PaymentTelegramDeps,
): Promise<{ decision: 'AUTO_VERIFY' | 'NEEDS_REVIEW' | 'SKIPPED'; paymentStatus: string }> {
  const resolved = resolveDeps(deps);
  const now = resolved.now();
  const submission = await prisma.paymentSubmission.findUnique({
    where: { id: submissionId },
    include: { proofMedia: true },
  });
  if (!submission) {
    return { decision: 'SKIPPED', paymentStatus: 'PAYMENT_SUBMITTED' };
  }
  const order = await prisma.order.findUnique({ where: { id: submission.orderId } });
  if (!order || submission.status !== 'PAYMENT_SUBMITTED') {
    return {
      decision: 'SKIPPED',
      paymentStatus: order?.paymentStatus || 'PAYMENT_SUBMITTED',
    };
  }

  const mediaUrl = submission.proofMedia?.url ?? null;
  if (!submission.proofMediaId || !mediaUrl || !/^data:image\//i.test(mediaUrl)) {
    return { decision: 'SKIPPED', paymentStatus: order.paymentStatus };
  }
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(mediaUrl.trim());
  if (!match) {
    return { decision: 'SKIPPED', paymentStatus: order.paymentStatus };
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');

  let ocrFailed = false;
  let text = '';
  let confidence = 0;
  try {
    const ocr = await resolved.runOcr(buffer);
    text = typeof ocr?.text === 'string' ? ocr.text : '';
    confidence = Number.isFinite(ocr?.confidence) ? ocr.confidence : 0;
  } catch {
    ocrFailed = true;
    text = '';
    confidence = 0;
  }

  const evaluation = evaluatePaymentReceipt({
    text,
    orderTotal: order.total,
    orderCreatedAt: order.createdAt,
    now,
    instapayHandle: instapayHandle(),
    recipientName: process.env.INSTAPAY_RECIPIENT_NAME || null,
  });

  const rejectedCount = await prisma.paymentSubmission.count({
    where: { orderId: order.id, status: 'REJECTED', id: { not: submission.id } },
  });
  const forcedReview = order.paymentStatus === 'REJECTED' || rejectedCount > 0;

  const link = await prisma.telegramOrderLink.findFirst({
    where: { orderId: order.id, chatId: { not: null } },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
  });

  const outcome = await applyOcrOutcome({
    submissionId: submission.id,
    evaluation,
    confidence,
    ocrFailed,
    forcedReview,
    linkId: link?.id ?? null,
    chatId: link?.chatId ?? null,
    sendCustomerOnNeedsReview: false,
    now,
    deps: resolved,
  });

  if (!outcome.applied) {
    const fresh = await prisma.order.findUnique({
      where: { id: order.id },
      select: { paymentStatus: true },
    });
    return {
      decision: 'SKIPPED',
      paymentStatus: fresh?.paymentStatus || order.paymentStatus,
    };
  }

  return {
    decision: outcome.decision,
    paymentStatus: outcome.decision === 'AUTO_VERIFY' ? 'PAID' : 'UNDER_VERIFICATION',
  };
}

export async function syncManualPaymentDecision(
  orderId: string,
  paymentStatus: 'PAID' | 'REJECTED',
  options?: {
    adminId?: string | null;
    reason?: string | null;
    previousPaymentStatus?: string | null;
    deps?: PaymentTelegramDeps;
  },
): Promise<void> {
  try {
    const resolved = resolveDeps(options?.deps);
    const now = resolved.now();
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return;

    const link = await prisma.telegramOrderLink.findFirst({
      where: { orderId, chatId: { not: null } },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });

    const reason = options?.reason?.trim() || null;
    const nextSubmissionStatus = paymentStatus === 'PAID' ? 'VERIFIED' : 'REJECTED';
    await prisma.paymentSubmission.updateMany({
      where: {
        orderId,
        status: { in: ['PAYMENT_SUBMITTED', 'UNDER_VERIFICATION'] },
      },
      data: {
        status: nextSubmissionStatus,
        verifiedAt: now,
        verifiedById: options?.adminId ?? null,
        rejectionReason: paymentStatus === 'REJECTED' ? reason || 'مرفوض' : null,
      },
    });

    if (paymentStatus === 'REJECTED' && link) {
      await prisma.telegramOrderLink.updateMany({
        where: { id: link.id },
        data: { state: 'NEEDS_REVIEW' },
      });
    }

    if (link?.chatId && options?.previousPaymentStatus !== paymentStatus) {
      const number = escapeHtml(order.number);
      let text: string;
      if (paymentStatus === 'PAID') {
        text = `✅ تم تأكيد الدفع بنجاح — أوردر <b>${number}</b> بقى مؤكد وهنبدأ تجهيزه.`;
      } else {
        text = `❌ تم رفض إثبات الدفع — أوردر <b>${number}</b>${
          reason ? `\nالسبب: ${escapeHtml(reason)}` : ''
        }\nتقدر تبعت سكرين تحويل جديد هنا أو من صفحة الأوردر.`;
      }
      await safeSend(resolved, link.chatId, text);
    }
  } catch {
    // Manual sync must never throw into the admin order flow.
  }
}
