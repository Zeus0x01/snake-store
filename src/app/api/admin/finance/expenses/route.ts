import { NextResponse } from 'next/server';
import { requireAdminApi } from '@/lib/auth';
import { requireMutationOrigin } from '@/lib/rate-limit';
import {
  createExpense,
  listExpenses,
  updateExpense,
  voidExpense,
} from '@/server/finance-admin';
import { FinanceError } from '@/server/finance';

export const dynamic = 'force-dynamic';

function handleError(error: unknown) {
  if (error instanceof FinanceError) {
    return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  }
  if (error instanceof RangeError) {
    return NextResponse.json({ ok: false, error: 'نطاق التاريخ غير صالح' }, { status: 400 });
  }
  console.error('expenses route failed', error);
  return NextResponse.json({ ok: false, error: 'تعذر تنفيذ العملية' }, { status: 500 });
}

export async function GET(request: Request) {
  const { admin, response } = await requireAdminApi('finance.view');
  if (!admin) return response;
  const url = new URL(request.url);
  try {
    const expenses = await listExpenses({
      category: url.searchParams.get('category'),
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
      includeVoided: url.searchParams.get('includeVoided') === '1',
    });
    return NextResponse.json({ ok: true, expenses });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('finance.expenses');
  if (!admin) return response;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new FinanceError('بيانات المصروف غير مكتملة');
    const expense = await createExpense(admin.id, body as Record<string, unknown>);
    return NextResponse.json({ ok: true, expense });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('finance.expenses');
  if (!admin) return response;
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new FinanceError('بيانات التعديل غير مكتملة');
    const record = body as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id.trim() : '';
    if (!id) throw new FinanceError('معرف المصروف مطلوب');
    const expense = await updateExpense(admin.id, id, record);
    return NextResponse.json({ ok: true, expense });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  const forbidden = requireMutationOrigin(request);
  if (forbidden) return forbidden;
  const { admin, response } = await requireAdminApi('finance.expenses');
  if (!admin) return response;
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => null);
    const record = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const id =
      (typeof record.id === 'string' ? record.id.trim() : '') || (url.searchParams.get('id') || '').trim();
    if (!id) throw new FinanceError('معرف المصروف مطلوب');
    const reason =
      (typeof record.reason === 'string' ? record.reason : '') || url.searchParams.get('reason') || '';
    const expense = await voidExpense(admin.id, id, reason);
    return NextResponse.json({ ok: true, expense });
  } catch (error) {
    return handleError(error);
  }
}
