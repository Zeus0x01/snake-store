import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import { logActivity } from '@/lib/audit';
import { moneyText, parseMoneyInput } from '@/lib/decimal';
import { getSetting, setSetting, DEFAULT_FINANCE } from '@/server/settings';
import { FinanceError } from '@/server/finance';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { admin, response } = await requireAdminApi('finance.view');
  if (!admin) return response;
  const finance = await getSetting<typeof DEFAULT_FINANCE>('finance');
  return NextResponse.json({
    ok: true,
    settings: {
      paymentFeePercent: finance.paymentFeePercent || '0',
      paymentFeeFixed: finance.paymentFeeFixed || '0',
    },
  });
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('finance.manage');
  if (!admin) return response;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new FinanceError('الإعدادات غير مكتملة');
    const record = body as Record<string, unknown>;
    const percent =
      parseMoneyInput(record.paymentFeePercent ?? '0', { allowZero: true, max: '100' }) ?? parseMoneyInput('0', { allowZero: true });
    const fixed =
      parseMoneyInput(record.paymentFeeFixed ?? '0', { allowZero: true, max: '999999999999.99' }) ??
      parseMoneyInput('0', { allowZero: true });
    if (!percent || !fixed) throw new FinanceError('قيم الرسوم غير صالحة');
    const saved = await setSetting(
      'finance',
      { paymentFeePercent: moneyText(percent), paymentFeeFixed: moneyText(fixed) },
      admin.id,
    );
    await logActivity({
      adminId: admin.id,
      action: 'FINANCE_SETTINGS_UPDATED',
      resourceType: 'StoreSetting',
      resourceId: 'group:finance',
      summary: 'تحديث إعدادات رسوم الدفع',
      metadata: { paymentFeePercent: moneyText(percent), paymentFeeFixed: moneyText(fixed) },
    });
    return NextResponse.json({ ok: true, settings: saved });
  } catch (error) {
    if (error instanceof FinanceError || error instanceof Error) {
      return NextResponse.json({ ok: false, error: error.message || 'قيم غير صالحة' }, { status: 400 });
    }
    console.error('finance settings failed', error);
    return NextResponse.json({ ok: false, error: 'تعذر حفظ الإعدادات' }, { status: 500 });
  }
}
