import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { cairoDayStartUtc } from '@/lib/dates';
import { dec, moneyText, parseMoneyInput } from '@/lib/decimal';
import {
  AD_PLATFORMS,
  CAPITAL_TYPES,
  EXPENSE_CATEGORIES,
} from '@/lib/finance-types';
import { FinanceError } from '@/server/finance';

function requiredText(value: unknown, label: string, max: number, min = 1): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < min) throw new FinanceError(`${label} مطلوب`);
  if (text.length > max) throw new FinanceError(`${label} طويل جدًا`);
  return text;
}

function optionalText(value: unknown, max: number): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (text.length > max) throw new FinanceError('النص طويل جدًا');
  return text;
}

function parseDay(value: unknown, label: string): Date {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new FinanceError(`${label} غير صحيح`);
  try {
    return cairoDayStartUtc(text);
  } catch {
    throw new FinanceError(`${label} غير صحيح`);
  }
}

function optionalDay(value: unknown, label: string): Date | null {
  if (value === null || value === undefined || value === '') return null;
  return parseDay(value, label);
}

function parsePaymentStatus(value: unknown, fallback: string): 'PAID' | 'UNPAID' {
  const text = value === undefined || value === null || value === '' ? fallback : String(value).trim().toUpperCase();
  if (text !== 'PAID' && text !== 'UNPAID') throw new FinanceError('حالة السداد غير صالحة');
  return text;
}

function idempotencyKey(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return requiredText(value, 'مفتاح العملية', 120);
}

function isUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export function formatExpense(row: {
  id: string;
  date: Date;
  category: string;
  amount: Prisma.Decimal;
  description: string;
  note: string | null;
  reference: string | null;
  vendor: string | null;
  paymentStatus: string;
  paidAt: Date | null;
  voidedAt: Date | null;
  voidReason: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    date: row.date,
    category: row.category,
    amount: moneyText(row.amount),
    description: row.description,
    note: row.note,
    reference: row.reference,
    vendor: row.vendor,
    paymentStatus: row.paymentStatus,
    paidAt: row.paidAt,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    createdAt: row.createdAt,
  };
}

export function formatCapitalMovement(row: {
  id: string;
  date: Date;
  type: string;
  category: string;
  amount: Prisma.Decimal;
  description: string;
  reference: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    date: row.date,
    type: row.type,
    category: row.category,
    amount: moneyText(row.amount),
    description: row.description,
    reference: row.reference,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    createdAt: row.createdAt,
  };
}

export function formatAdExpense(row: {
  id: string;
  platform: string;
  campaignName: string;
  date: Date;
  amount: Prisma.Decimal;
  attributedRevenue: Prisma.Decimal;
  currency: string;
  paymentStatus: string;
  paidAt: Date | null;
  notes: string | null;
  reference: string | null;
  voidedAt: Date | null;
  voidReason: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    platform: row.platform,
    campaignName: row.campaignName,
    date: row.date,
    amount: moneyText(row.amount),
    attributedRevenue: moneyText(row.attributedRevenue),
    currency: row.currency,
    paymentStatus: row.paymentStatus,
    paidAt: row.paidAt,
    notes: row.notes,
    reference: row.reference,
    voidedAt: row.voidedAt,
    voidReason: row.voidReason,
    createdAt: row.createdAt,
  };
}

export async function listExpenses(filters: {
  category?: string | null;
  from?: string | null;
  to?: string | null;
  includeVoided?: boolean;
}) {
  const where: Prisma.ExpenseWhereInput = {};
  if (filters.category) where.category = filters.category;
  if (filters.includeVoided) {
    // include voided
  } else {
    where.voidedAt = null;
  }
  if (filters.from || filters.to) {
    where.date = {};
    if (filters.from) where.date.gte = cairoDayStartUtc(filters.from);
    if (filters.to) {
      const end = cairoDayStartUtc(filters.to);
      end.setUTCDate(end.getUTCDate() + 1);
      where.date.lt = end;
    }
  }
  const rows = await prisma.expense.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: 500 });
  return rows.map(formatExpense);
}

export async function createExpense(adminId: string, raw: Record<string, unknown>) {
  const category = requiredText(raw.category, 'التصنيف', 40).toUpperCase();
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) throw new FinanceError('تصنيف المصروف غير صالح');
  const date = parseDay(raw.date, 'تاريخ المصروف');
  const amount = parseMoneyInput(raw.amount, { allowZero: false, max: '999999999999.99' });
  if (!amount) throw new FinanceError('قيمة المصروف مطلوبة');
  const description = requiredText(raw.description, 'وصف المصروف', 500, 2);
  const paymentStatus = parsePaymentStatus(raw.paymentStatus, 'PAID');
  const paidAtInput = optionalDay(raw.paidAt, 'تاريخ السداد');
  const paidAt = paymentStatus === 'PAID' ? paidAtInput ?? date : null;
  const key = idempotencyKey(raw.idempotencyKey);
  try {
    const created = await prisma.expense.create({
      data: {
        date,
        category,
        amount,
        description,
        note: optionalText(raw.note, 1000),
        reference: optionalText(raw.reference, 120),
        vendor: optionalText(raw.vendor, 160),
        paymentStatus,
        paidAt,
        idempotencyKey: key,
        createdById: adminId,
      },
    });
    await logActivity({
      adminId,
      action: 'EXPENSE_CREATED',
      resourceType: 'Expense',
      resourceId: created.id,
      summary: `تسجيل مصروف: ${description}`,
      metadata: { category, amount: moneyText(amount), paymentStatus },
    });
    return formatExpense(created);
  } catch (error) {
    if (isUniqueError(error)) throw new FinanceError('تم تسجيل هذه العملية بالفعل', 409);
    throw error;
  }
}

export async function updateExpense(adminId: string, id: string, raw: Record<string, unknown>) {
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing) throw new FinanceError('المصروف غير موجود', 404);
  if (existing.voidedAt) throw new FinanceError('لا يمكن تعديل مصروف ملغي', 409);
  const data: Prisma.ExpenseUpdateInput = {};
  const before: Record<string, unknown> = {
    date: existing.date.toISOString(),
    category: existing.category,
    amount: moneyText(existing.amount),
    description: existing.description,
    paymentStatus: existing.paymentStatus,
  };
  if (raw.category !== undefined) {
    const category = requiredText(raw.category, 'التصنيف', 40).toUpperCase();
    if (!(EXPENSE_CATEGORIES as readonly string[]).includes(category)) throw new FinanceError('تصنيف المصروف غير صالح');
    data.category = category;
  }
  if (raw.date !== undefined) data.date = parseDay(raw.date, 'تاريخ المصروف');
  if (raw.amount !== undefined) {
    const amount = parseMoneyInput(raw.amount, { allowZero: false, max: '999999999999.99' });
    if (!amount) throw new FinanceError('قيمة المصروف مطلوبة');
    data.amount = amount;
  }
  if (raw.description !== undefined) data.description = requiredText(raw.description, 'وصف المصروف', 500, 2);
  if (raw.note !== undefined) data.note = optionalText(raw.note, 1000);
  if (raw.reference !== undefined) data.reference = optionalText(raw.reference, 120);
  if (raw.vendor !== undefined) data.vendor = optionalText(raw.vendor, 160);

  const nextStatus =
    raw.paymentStatus !== undefined ? parsePaymentStatus(raw.paymentStatus, existing.paymentStatus) : existing.paymentStatus;
  const nextDate = raw.date !== undefined ? parseDay(raw.date, 'تاريخ المصروف') : existing.date;
  if (raw.paymentStatus !== undefined || raw.paidAt !== undefined) {
    data.paymentStatus = nextStatus;
    if (nextStatus === 'UNPAID') {
      data.paidAt = null;
    } else {
      const paidAtInput = raw.paidAt !== undefined ? optionalDay(raw.paidAt, 'تاريخ السداد') : existing.paidAt;
      data.paidAt = paidAtInput ?? nextDate;
    }
  }

  const updated = await prisma.expense.update({ where: { id }, data: { ...data, updatedById: adminId } });
  await logActivity({
    adminId,
    action: 'EXPENSE_UPDATED',
    resourceType: 'Expense',
    resourceId: id,
    summary: `تعديل مصروف: ${updated.description}`,
    metadata: {
      before,
      after: {
        date: updated.date.toISOString(),
        category: updated.category,
        amount: moneyText(updated.amount),
        description: updated.description,
        paymentStatus: updated.paymentStatus,
      },
    },
  });
  return formatExpense(updated);
}

export async function voidExpense(adminId: string, id: string, reasonInput: unknown) {
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing) throw new FinanceError('المصروف غير موجود', 404);
  if (existing.voidedAt) return formatExpense(existing);
  const reason = requiredText(reasonInput, 'سبب الإلغاء', 300, 2);
  const updated = await prisma.expense.update({
    where: { id },
    data: { voidedAt: new Date(), voidReason: reason, updatedById: adminId },
  });
  await logActivity({
    adminId,
    action: 'EXPENSE_VOIDED',
    resourceType: 'Expense',
    resourceId: id,
    summary: `إلغاء مصروف: ${existing.description}`,
    metadata: { amount: moneyText(existing.amount), category: existing.category, reason },
  });
  return formatExpense(updated);
}

export async function listCapitalMovements(includeVoided = false) {
  const rows = await prisma.capitalMovement.findMany({
    where: includeVoided ? {} : { voidedAt: null },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  });
  return rows.map(formatCapitalMovement);
}

export async function createCapitalMovement(adminId: string, raw: Record<string, unknown>) {
  const type = requiredText(raw.type, 'نوع الحركة', 40).toUpperCase();
  if (!(CAPITAL_TYPES as readonly string[]).includes(type)) throw new FinanceError('نوع حركة رأس المال غير صالح');
  const date = parseDay(raw.date, 'التاريخ');
  const amount = parseMoneyInput(raw.amount, { allowZero: false, max: '999999999999.99' });
  if (!amount) throw new FinanceError('المبلغ مطلوب');
  const description = requiredText(raw.description, 'الوصف', 500, 2);
  const category = optionalText(raw.category, 60) || type;
  const key = idempotencyKey(raw.idempotencyKey);
  try {
    const created = await prisma.capitalMovement.create({
      data: {
        date,
        type,
        category,
        amount,
        description,
        reference: optionalText(raw.reference, 120),
        idempotencyKey: key,
        createdById: adminId,
      },
    });
    await logActivity({
      adminId,
      action: 'CAPITAL_MOVEMENT_CREATED',
      resourceType: 'CapitalMovement',
      resourceId: created.id,
      summary: `حركة رأس مال: ${description}`,
      metadata: { type, amount: moneyText(amount), category },
    });
    return formatCapitalMovement(created);
  } catch (error) {
    if (isUniqueError(error)) throw new FinanceError('تم تسجيل هذه العملية بالفعل', 409);
    throw error;
  }
}

export async function updateCapitalMovement(adminId: string, id: string, raw: Record<string, unknown>) {
  const existing = await prisma.capitalMovement.findUnique({ where: { id } });
  if (!existing) throw new FinanceError('الحركة غير موجودة', 404);
  if (existing.voidedAt) throw new FinanceError('لا يمكن تعديل حركة ملغاة', 409);
  const data: Prisma.CapitalMovementUpdateInput = {};
  if (raw.type !== undefined) {
    const type = requiredText(raw.type, 'نوع الحركة', 40).toUpperCase();
    if (!(CAPITAL_TYPES as readonly string[]).includes(type)) throw new FinanceError('نوع حركة رأس المال غير صالح');
    data.type = type;
  }
  if (raw.date !== undefined) data.date = parseDay(raw.date, 'التاريخ');
  if (raw.amount !== undefined) {
    const amount = parseMoneyInput(raw.amount, { allowZero: false, max: '999999999999.99' });
    if (!amount) throw new FinanceError('المبلغ مطلوب');
    data.amount = amount;
  }
  if (raw.description !== undefined) data.description = requiredText(raw.description, 'الوصف', 500, 2);
  if (raw.category !== undefined) data.category = optionalText(raw.category, 60) || existing.type;
  if (raw.reference !== undefined) data.reference = optionalText(raw.reference, 120);
  const updated = await prisma.capitalMovement.update({ where: { id }, data });
  await logActivity({
    adminId,
    action: 'CAPITAL_MOVEMENT_UPDATED',
    resourceType: 'CapitalMovement',
    resourceId: id,
    summary: `تعديل حركة رأس مال: ${updated.description}`,
    metadata: {
      before: {
        type: existing.type,
        date: existing.date.toISOString(),
        amount: moneyText(existing.amount),
        description: existing.description,
        category: existing.category,
      },
      after: {
        type: updated.type,
        date: updated.date.toISOString(),
        amount: moneyText(updated.amount),
        description: updated.description,
        category: updated.category,
      },
    },
  });
  return formatCapitalMovement(updated);
}

export async function voidCapitalMovement(adminId: string, id: string, reasonInput: unknown) {
  const existing = await prisma.capitalMovement.findUnique({ where: { id } });
  if (!existing) throw new FinanceError('الحركة غير موجودة', 404);
  if (existing.voidedAt) return formatCapitalMovement(existing);
  const reason = requiredText(reasonInput, 'سبب الإلغاء', 300, 2);
  const updated = await prisma.capitalMovement.update({
    where: { id },
    data: { voidedAt: new Date(), voidReason: reason },
  });
  await logActivity({
    adminId,
    action: 'CAPITAL_MOVEMENT_VOIDED',
    resourceType: 'CapitalMovement',
    resourceId: id,
    summary: `إلغاء حركة رأس مال: ${existing.description}`,
    metadata: { type: existing.type, amount: moneyText(existing.amount), reason },
  });
  return formatCapitalMovement(updated);
}

export async function listAdExpenses(includeVoided = false) {
  const rows = await prisma.adExpense.findMany({
    where: includeVoided ? {} : { voidedAt: null },
    orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    take: 500,
  });
  return rows.map(formatAdExpense);
}

export async function createAdExpense(adminId: string, raw: Record<string, unknown>) {
  const platform = (optionalText(raw.platform, 40) || 'MANUAL').toUpperCase();
  if (!(AD_PLATFORMS as readonly string[]).includes(platform)) throw new FinanceError('المنصة غير صالحة');
  const campaignName = requiredText(raw.campaignName, 'اسم الحملة', 160, 2);
  const date = parseDay(raw.date, 'التاريخ');
  const amount = parseMoneyInput(raw.amount, { allowZero: false, max: '999999999999.99' });
  if (!amount) throw new FinanceError('مبلغ الإنفاق مطلوب');
  const attributedRevenue =
    parseMoneyInput(raw.attributedRevenue ?? '0', { allowZero: true, max: '999999999999.99' }) ?? dec(0);
  const currency = (optionalText(raw.currency, 3) || 'EGP').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new FinanceError('العملة غير صالحة');
  const paymentStatus = parsePaymentStatus(raw.paymentStatus, 'PAID');
  const paidAt = paymentStatus === 'PAID' ? optionalDay(raw.paidAt, 'تاريخ السداد') ?? date : null;
  const key = idempotencyKey(raw.idempotencyKey);
  try {
    const created = await prisma.adExpense.create({
      data: {
        platform,
        campaignName,
        date,
        amount,
        attributedRevenue,
        currency,
        paymentStatus,
        paidAt,
        notes: optionalText(raw.notes, 1000),
        reference: optionalText(raw.reference, 120),
        idempotencyKey: key,
        createdById: adminId,
      },
    });
    await logActivity({
      adminId,
      action: 'AD_EXPENSE_CREATED',
      resourceType: 'AdExpense',
      resourceId: created.id,
      summary: `إنفاق إعلاني يدوي: ${campaignName}`,
      metadata: {
        platform,
        amount: moneyText(amount),
        attributedRevenue: moneyText(attributedRevenue),
        currency,
        paymentStatus,
        manualAttribution: true,
      },
    });
    return formatAdExpense(created);
  } catch (error) {
    if (isUniqueError(error)) throw new FinanceError('تم تسجيل هذه العملية بالفعل', 409);
    throw error;
  }
}

export async function updateAdExpense(adminId: string, id: string, raw: Record<string, unknown>) {
  const existing = await prisma.adExpense.findUnique({ where: { id } });
  if (!existing) throw new FinanceError('سجل الإنفاق غير موجود', 404);
  if (existing.voidedAt) throw new FinanceError('لا يمكن تعديل سجل ملغي', 409);
  const data: Prisma.AdExpenseUpdateInput = { updatedById: adminId };
  if (raw.platform !== undefined) {
    const platform = requiredText(raw.platform, 'المنصة', 40).toUpperCase();
    if (!(AD_PLATFORMS as readonly string[]).includes(platform)) throw new FinanceError('المنصة غير صالحة');
    data.platform = platform;
  }
  if (raw.campaignName !== undefined) data.campaignName = requiredText(raw.campaignName, 'اسم الحملة', 160, 2);
  if (raw.date !== undefined) data.date = parseDay(raw.date, 'التاريخ');
  if (raw.amount !== undefined) {
    const amount = parseMoneyInput(raw.amount, { allowZero: false, max: '999999999999.99' });
    if (!amount) throw new FinanceError('مبلغ الإنفاق مطلوب');
    data.amount = amount;
  }
  if (raw.attributedRevenue !== undefined) {
    data.attributedRevenue =
      parseMoneyInput(raw.attributedRevenue, { allowZero: true, max: '999999999999.99' }) ?? dec(0);
  }
  if (raw.currency !== undefined) {
    const currency = requiredText(raw.currency, 'العملة', 3).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new FinanceError('العملة غير صالحة');
    data.currency = currency;
  }
  if (raw.notes !== undefined) data.notes = optionalText(raw.notes, 1000);
  if (raw.reference !== undefined) data.reference = optionalText(raw.reference, 120);
  if (raw.paymentStatus !== undefined || raw.paidAt !== undefined) {
    const status = raw.paymentStatus !== undefined ? parsePaymentStatus(raw.paymentStatus, existing.paymentStatus) : existing.paymentStatus;
    const nextDate = raw.date !== undefined ? parseDay(raw.date, 'التاريخ') : existing.date;
    data.paymentStatus = status;
    data.paidAt =
      status === 'UNPAID'
        ? null
        : raw.paidAt !== undefined
          ? optionalDay(raw.paidAt, 'تاريخ السداد') ?? nextDate
          : existing.paidAt ?? nextDate;
  }
  const updated = await prisma.adExpense.update({ where: { id }, data });
  await logActivity({
    adminId,
    action: 'AD_EXPENSE_UPDATED',
    resourceType: 'AdExpense',
    resourceId: id,
    summary: `تعديل إنفاق إعلاني: ${updated.campaignName}`,
    metadata: {
      before: {
        platform: existing.platform,
        campaignName: existing.campaignName,
        amount: moneyText(existing.amount),
        attributedRevenue: moneyText(existing.attributedRevenue),
        currency: existing.currency,
      },
      after: {
        platform: updated.platform,
        campaignName: updated.campaignName,
        amount: moneyText(updated.amount),
        attributedRevenue: moneyText(updated.attributedRevenue),
        currency: updated.currency,
      },
    },
  });
  return formatAdExpense(updated);
}

export async function voidAdExpense(adminId: string, id: string, reasonInput: unknown) {
  const existing = await prisma.adExpense.findUnique({ where: { id } });
  if (!existing) throw new FinanceError('سجل الإنفاق غير موجود', 404);
  if (existing.voidedAt) return formatAdExpense(existing);
  const reason = requiredText(reasonInput, 'سبب الإلغاء', 300, 2);
  const updated = await prisma.adExpense.update({
    where: { id },
    data: { voidedAt: new Date(), voidReason: reason, updatedById: adminId },
  });
  await logActivity({
    adminId,
    action: 'AD_EXPENSE_VOIDED',
    resourceType: 'AdExpense',
    resourceId: id,
    summary: `إلغاء إنفاق إعلاني: ${existing.campaignName}`,
    metadata: { amount: moneyText(existing.amount), currency: existing.currency, reason },
  });
  return formatAdExpense(updated);
}
