import { NextResponse } from 'next/server';
import { getPublicNav } from '@/server/cms';
import { getPublicSettings } from '@/server/settings';
import { getCommerceConfig } from '@/server/commerce';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [settings, header, footer, commerce] = await Promise.all([
      getPublicSettings(),
      getPublicNav('header'),
      getPublicNav('footer'),
      getCommerceConfig(),
    ]);
    return NextResponse.json({
      ok: true,
      settings,
      storeControl: settings.storeControl,
      nav: { header, footer },
      commerce,
    });
  } catch (e) {
    console.error('public site failed', e);
    return NextResponse.json({ ok: false, error: 'site_unavailable' }, { status: 500 });
  }
}
