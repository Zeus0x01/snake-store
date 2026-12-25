import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { runDueScheduledTasks } from '@/server/scheduler';

export const dynamic = 'force-dynamic';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export async function GET(request: Request) {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) {
    return NextResponse.json({ ok: false, error: 'CRON_SECRET is not configured' }, { status: 503 });
  }
  const header = request.headers.get('authorization') || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!provided || !safeEqual(provided, secret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized cron request' }, { status: 401 });
  }

  try {
    const result = await runDueScheduledTasks({ limit: 50 });
    let automationRetries = 0;
    try {
      const mod = (await import('@/server/automations')) as {
        retryDueAutomationRuns?: (limit?: number) => Promise<{ processed: number }>;
      };
      automationRetries = (await mod.retryDueAutomationRuns?.(20))?.processed || 0;
    } catch (error) {
      console.error('automation retry sweep failed', error);
    }
    return NextResponse.json({ ok: true, ...result, automationRetries });
  } catch (error) {
    console.error('scheduler cron failed', error);
    return NextResponse.json({ ok: false, error: 'Scheduler cron failed' }, { status: 500 });
  }
}
