import { cookies } from 'next/headers';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { logActivity } from '@/lib/audit';
import { getStoreAccessSecret } from '@/lib/store-control';
import {
  DROP_STATUSES,
  dropAccessCookieName,
  hashDropAccessCode,
  isDropPubliclyVisible,
  normalizeDropStatus,
  verifyDropAccessCookieValue,
  type DropStatus,
  type DropVisibility,
} from '@/lib/drop-access';
import { toPublic } from '@/lib/products';
import { publicProductWithDropsSelect } from '@/lib/product-select';
import type { PublicProduct } from '@/lib/product-types';
import { scheduleTask } from '@/server/scheduler';

export type DropWithProducts = Prisma.DropGetPayload<{
  include: { products: { include: { product: { include: { sizes: true } } } } };
}>;

export type PublicDrop = {
  id: string;
  slug: string;
  name: string;
  number: number;
  description: string | null;
  coverMediaId: string | null;
  releaseDate: string | null;
  earlyAccessAt: string | null;
  closeAt: string | null;
  requireAccessCode: boolean;
  status: DropStatus;
  publishedAt: string | null;
};

type DropStockSource = {
  products: { product?: { active?: boolean; sizes?: { stock: number; active?: boolean | null }[] } | null }[];
};

function totalDropStock(drop: DropStockSource): number {
  let total = 0;
  for (const link of drop.products) {
    if (!link.product || link.product.active === false) continue;
    for (const size of link.product.sizes || []) {
      if (size.active === false) continue;
      total += Math.max(0, Number(size.stock) || 0);
    }
  }
  return total;
}

async function archivePreviousEnabled(): Promise<boolean> {
  try {
    const row = await prisma.storeSetting.findUnique({ where: { key: 'group:drops' } });
    const value = row?.value;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Boolean((value as Record<string, unknown>).archivePrevious);
    }
  } catch {
    // Default to not archiving previous drops.
  }
  return false;
}

async function dispatchDropAutomation(payload: Record<string, unknown>): Promise<void> {
  try {
    // Automations are added by Plan B; use a variable specifier so this module
    // compiles before that file exists and becomes live once it is added.
    const modulePath = './automations';
    const mod = (await import(modulePath)) as {
      dispatchAutomationTrigger?: (event: string, payload: Record<string, unknown>) => Promise<unknown>;
    };
    if (typeof mod.dispatchAutomationTrigger === 'function') {
      await mod.dispatchAutomationTrigger('DROP_LAUNCH_TIME_REACHED', payload);
    }
  } catch {
    // Automation engine not installed yet — drop launch still succeeds.
  }
}

async function activateDrop(
  drop: { id: string; name: string; slug: string; number: number; publishedAt: Date | null },
  adminId: string | null,
  meta: { system?: boolean; previousStatus?: string; archivePrevious?: boolean } = {},
): Promise<void> {
  const now = new Date();
  const archivePrevious =
    typeof meta.archivePrevious === 'boolean' ? meta.archivePrevious : await archivePreviousEnabled();

  await prisma.$transaction(async (tx) => {
    await tx.drop.update({
      where: { id: drop.id },
      data: {
        status: 'LIVE',
        publishedAt: drop.publishedAt ?? now,
        archivedAt: null,
        isCurrent: true,
      },
    });
    await tx.drop.updateMany({
      where: { id: { not: drop.id }, isCurrent: true },
      data: { isCurrent: false },
    });
  });

  if (archivePrevious) {
    const previousLive = await prisma.drop.findMany({
      where: { id: { not: drop.id }, status: 'LIVE' },
      select: { id: true, name: true },
    });
    for (const old of previousLive) {
      await prisma.drop.updateMany({
        where: { id: old.id, status: 'LIVE' },
        data: { status: 'ARCHIVED', archivedAt: now, isCurrent: false },
      });
      await logActivity({
        adminId,
        action: 'DROP_ARCHIVED',
        resourceType: 'Drop',
        resourceId: old.id,
        summary: `أرشفة الدروب السابق ${old.name} عند إطلاق دروب جديد`,
        metadata: { system: Boolean(meta.system), archivedByDropId: drop.id },
      });
    }
  }

  await logActivity({
    adminId,
    action: 'DROP_LAUNCHED',
    resourceType: 'Drop',
    resourceId: drop.id,
    summary: `${meta.system ? 'إطلاق تلقائي' : 'إطلاق'} دروب ${drop.name}`,
    metadata: {
      system: Boolean(meta.system),
      previousStatus: meta.previousStatus || null,
      slug: drop.slug,
      number: drop.number,
    },
  });

  if (meta.previousStatus !== 'SOLD_OUT') {
    await dispatchDropAutomation({ dropId: drop.id, name: drop.name, slug: drop.slug, number: drop.number });
  }
}

async function closeDropRecord(drop: { id: string; name: string }, adminId: string | null, system = false): Promise<void> {
  await prisma.drop.updateMany({
    where: { id: drop.id, status: { in: ['SCHEDULED', 'LIVE', 'SOLD_OUT'] } },
    data: { status: 'CLOSED' },
  });
  await logActivity({
    adminId,
    action: 'DROP_CLOSED',
    resourceType: 'Drop',
    resourceId: drop.id,
    summary: `${system ? 'إغلاق تلقائي' : 'إغلاق'} دروب ${drop.name}`,
    metadata: { system },
  });
}

export async function refreshDropLifecycle(nowInput?: Date): Promise<void> {
  const now = nowInput ? new Date(nowInput) : new Date();
  const drops = await prisma.drop.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      number: true,
      status: true,
      publishedAt: true,
      releaseDate: true,
      closeAt: true,
      products: {
        select: {
          product: {
            select: {
              active: true,
              sizes: { where: { active: true }, select: { stock: true } },
            },
          },
        },
      },
    },
  });

  for (const drop of drops) {
    const normalized = normalizeDropStatus(drop.status);
    if (normalized !== drop.status) {
      await prisma.drop.update({
        where: { id: drop.id },
        data: {
          status: normalized,
          ...(normalized === 'LIVE' && !drop.publishedAt ? { publishedAt: now } : {}),
        },
      });
    }

    if (normalized === 'DRAFT' || normalized === 'ARCHIVED' || normalized === 'CLOSED') continue;

    const stock = totalDropStock(drop);
    let next: DropStatus = normalized;

    if (normalized === 'SCHEDULED') {
      if (drop.closeAt && drop.closeAt.getTime() <= now.getTime()) next = 'CLOSED';
      else if (drop.releaseDate && drop.releaseDate.getTime() <= now.getTime()) {
        next = stock <= 0 ? 'SOLD_OUT' : 'LIVE';
      }
    } else if (normalized === 'LIVE') {
      if (drop.closeAt && drop.closeAt.getTime() <= now.getTime()) next = 'CLOSED';
      else if (drop.products.length > 0 && stock <= 0) next = 'SOLD_OUT';
    } else if (normalized === 'SOLD_OUT') {
      if (drop.closeAt && drop.closeAt.getTime() <= now.getTime()) next = 'CLOSED';
      else if (stock > 0) next = 'LIVE';
    }

    if (next === normalized) continue;

    if (next === 'LIVE') {
      await activateDrop(drop, null, { system: true, previousStatus: normalized });
    } else if (next === 'CLOSED') {
      await closeDropRecord(drop, null, true);
    } else if (next === 'SOLD_OUT') {
      await prisma.drop.update({ where: { id: drop.id }, data: { status: 'SOLD_OUT' } });
    }
  }
}

export async function launchDropNow(
  dropId: string,
  adminId?: string | null,
  opts?: { archivePrevious?: boolean },
) {
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop) throw new Error('Drop not found');
  const status = normalizeDropStatus(drop.status);
  if (status === 'LIVE') return drop;
  if (status === 'ARCHIVED' || status === 'CLOSED') {
    throw new Error(`Cannot launch drop from status ${drop.status}`);
  }
  await activateDrop(drop, adminId || null, { previousStatus: drop.status, archivePrevious: opts?.archivePrevious });
  return prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
}

export async function closeDropNow(dropId: string, adminId?: string | null) {
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop) throw new Error('Drop not found');
  const status = normalizeDropStatus(drop.status);
  if (status === 'CLOSED') return drop;
  if (status === 'ARCHIVED') throw new Error(`Cannot close drop from status ${drop.status}`);
  await closeDropRecord(drop, adminId || null, false);
  return prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
}

export async function archiveDropNow(dropId: string, adminId?: string | null) {
  const drop = await prisma.drop.findUnique({ where: { id: dropId } });
  if (!drop) throw new Error('Drop not found');
  if (normalizeDropStatus(drop.status) === 'ARCHIVED') return drop;
  const now = new Date();
  await prisma.drop.update({
    where: { id: dropId },
    data: { status: 'ARCHIVED', archivedAt: now, isCurrent: false },
  });
  await logActivity({
    adminId: adminId || null,
    action: 'DROP_ARCHIVED',
    resourceType: 'Drop',
    resourceId: dropId,
    summary: `أرشفة دروب ${drop.name}`,
    metadata: { system: !adminId },
  });
  return prisma.drop.findUniqueOrThrow({ where: { id: dropId } });
}

export async function validateDropAccessCode(
  dropId: string,
  code: string,
): Promise<{ ok: boolean; codeId?: string; error?: string }> {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return { ok: false, error: 'Invalid access code' };
  const row = await prisma.dropAccessCode.findUnique({ where: { codeHash: hashDropAccessCode(normalized) } });
  if (!row || row.dropId !== dropId) return { ok: false, error: 'Invalid access code' };
  if (!row.active) return { ok: false, error: 'Invalid access code' };
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return { ok: false, error: 'Invalid access code' };
  if (row.maxUses !== null && row.uses >= row.maxUses) return { ok: false, error: 'Invalid access code' };

  const consumed = await prisma.dropAccessCode.updateMany({
    where: { id: row.id, active: true, uses: row.uses },
    data: { uses: { increment: 1 } },
  });
  if (consumed.count !== 1) return { ok: false, error: 'Invalid access code' };
  return { ok: true, codeId: row.id };
}

export async function getDropAccessForRequest(dropId: string): Promise<boolean> {
  try {
    const jar = await cookies();
    const value = jar.get(dropAccessCookieName(dropId))?.value;
    return verifyDropAccessCookieValue(value, dropId, getStoreAccessSecret());
  } catch {
    return false;
  }
}

export async function getPublicDrop(slug: string, hasAccess?: boolean): Promise<{
  drop: PublicDrop;
  products: PublicProduct[];
  access: DropVisibility;
  now: string;
} | null> {
  const now = new Date();
  const drop = await prisma.drop.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      name: true,
      number: true,
      description: true,
      coverMediaId: true,
      status: true,
      releaseDate: true,
      earlyAccessAt: true,
      closeAt: true,
      requireAccessCode: true,
      publishedAt: true,
      products: {
        orderBy: { position: 'asc' },
        select: { productId: true, product: { select: publicProductWithDropsSelect } },
      },
    },
  });
  if (!drop) return null;
  const status = normalizeDropStatus(drop.status);
  if (status === 'DRAFT' || status === 'ARCHIVED') return null;

  const grant = hasAccess ?? (await getDropAccessForRequest(drop.id));
  const access = isDropPubliclyVisible(
    {
      status,
      releaseDate: drop.releaseDate,
      earlyAccessAt: drop.earlyAccessAt,
      closeAt: drop.closeAt,
      requireAccessCode: drop.requireAccessCode,
    },
    now,
    grant,
  );

  const products = access.visible
    ? drop.products
        .filter((link) => link.product && link.product.active)
        .map((link) => ({ ...toPublic(link.product), dropIds: [drop.id] }))
    : [];

  return {
    drop: {
      id: drop.id,
      slug: drop.slug,
      name: drop.name,
      number: drop.number,
      description: drop.description,
      coverMediaId: drop.coverMediaId,
      releaseDate: drop.releaseDate ? drop.releaseDate.toISOString() : null,
      earlyAccessAt: drop.earlyAccessAt ? drop.earlyAccessAt.toISOString() : null,
      closeAt: drop.closeAt ? drop.closeAt.toISOString() : null,
      requireAccessCode: drop.requireAccessCode,
      status,
      publishedAt: drop.publishedAt ? drop.publishedAt.toISOString() : null,
    },
    products,
    access,
    now: now.toISOString(),
  };
}

type DropAccessLink = {
  productId: string;
  dropId: string;
  drop: {
    id: string;
    status: string;
    releaseDate: Date | null;
    earlyAccessAt: Date | null;
    closeAt: Date | null;
    requireAccessCode: boolean;
  };
};

export async function getDropAccessStateForProducts(
  productIds: string[],
  nowInput?: Date,
  preloadedLinks?: DropAccessLink[],
): Promise<Record<string, { accessible: boolean; purchasable: boolean; dropIds: string[] }>> {
  const ids = [...new Set(productIds.map(String).filter(Boolean))];
  const result: Record<string, { accessible: boolean; purchasable: boolean; dropIds: string[] }> = {};
  for (const id of ids) result[id] = { accessible: true, purchasable: true, dropIds: [] };
  if (!ids.length) return result;

  const idSet = new Set(ids);
  const links: DropAccessLink[] = preloadedLinks
    ? preloadedLinks.filter((link) => idSet.has(link.productId))
    : await prisma.dropProduct.findMany({
        where: { productId: { in: ids } },
        select: {
          productId: true,
          dropId: true,
          drop: {
            select: {
              id: true,
              status: true,
              releaseDate: true,
              earlyAccessAt: true,
              closeAt: true,
              requireAccessCode: true,
            },
          },
        },
      });
  if (!links.length) return result;

  const now = nowInput ? new Date(nowInput) : new Date();
  const dropIds = [...new Set(links.map((link) => link.dropId))];
  const grants = new Map<string, boolean>();
  for (const dropId of dropIds) {
    grants.set(dropId, await getDropAccessForRequest(dropId));
  }

  for (const id of ids) {
    const productLinks = links.filter((link) => link.productId === id);
    if (!productLinks.length) continue;
    let accessible = false;
    let purchasable = false;
    for (const link of productLinks) {
      const drop = link.drop;
      const visibility = isDropPubliclyVisible(
        {
          status: drop.status,
          releaseDate: drop.releaseDate,
          earlyAccessAt: drop.earlyAccessAt,
          closeAt: drop.closeAt,
          requireAccessCode: drop.requireAccessCode,
        },
        now,
        grants.get(drop.id) || false,
      );
      if (visibility.visible) accessible = true;
      if (visibility.purchasable) purchasable = true;
    }
    result[id] = { accessible, purchasable, dropIds: productLinks.map((link) => link.dropId) };
  }
  return result;
}

export async function isProductAvailableForPublic(productId: string, now?: Date): Promise<boolean> {
  const states = await getDropAccessStateForProducts([productId], now);
  return states[productId]?.accessible !== false;
}

export function normalizeDropStatusValue(value: unknown): DropStatus | null {
  if (typeof value !== 'string') return null;
  const normalized = normalizeDropStatus(value);
  return (DROP_STATUSES as string[]).includes(value.trim().toUpperCase()) || value.trim().toUpperCase() === 'PUBLISHED'
    ? normalized
    : null;
}

export async function syncDropScheduleTasks(
  drop: { id: string; name: string; status: string; releaseDate: Date | null; closeAt: Date | null },
  adminId?: string | null,
): Promise<void> {
  const now = new Date();
  const status = normalizeDropStatus(drop.status);
  const launchAt = drop.releaseDate && drop.releaseDate.getTime() > now.getTime() ? drop.releaseDate : null;
  const closeAt = drop.closeAt && drop.closeAt.getTime() > now.getTime() ? drop.closeAt : null;

  const shouldLaunch = status === 'SCHEDULED' && Boolean(launchAt);
  const shouldClose = Boolean(closeAt) && ['SCHEDULED', 'LIVE', 'SOLD_OUT'].includes(status);

  if (shouldLaunch && launchAt) {
    await upsertDropTask('DROP_LAUNCH', drop.id, launchAt, { dropId: drop.id, archivePrevious: await archivePreviousEnabled() }, adminId);
  } else {
    await cancelDropTasks('DROP_LAUNCH', drop.id);
  }

  if (shouldClose && closeAt) {
    await upsertDropTask('DROP_CLOSE', drop.id, closeAt, { dropId: drop.id }, adminId);
  } else {
    await cancelDropTasks('DROP_CLOSE', drop.id);
  }
}

async function cancelDropTasks(type: 'DROP_LAUNCH' | 'DROP_CLOSE', dropId: string): Promise<void> {
  await prisma.scheduledTask.updateMany({
    where: { type, targetType: 'Drop', targetId: dropId, status: 'SCHEDULED' },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });
}

async function upsertDropTask(
  type: 'DROP_LAUNCH' | 'DROP_CLOSE',
  dropId: string,
  runAt: Date,
  payload: Record<string, unknown>,
  adminId?: string | null,
): Promise<string> {
  const dedupeKey = `${type.toLowerCase()}:${dropId}:${runAt.toISOString()}`;
  const scheduled = await prisma.scheduledTask.findFirst({
    where: { type, targetType: 'Drop', targetId: dropId, status: 'SCHEDULED' },
    orderBy: { runAt: 'asc' },
  });
  if (scheduled) {
    await prisma.scheduledTask.update({
      where: { id: scheduled.id },
      data: { runAt, payload: payload as Prisma.InputJsonValue, dedupeKey },
    });
    return scheduled.id;
  }
  const existing = await prisma.scheduledTask.findUnique({ where: { dedupeKey } });
  if (existing) {
    await prisma.scheduledTask.update({
      where: { id: existing.id },
      data: {
        status: 'SCHEDULED',
        runAt,
        payload: payload as Prisma.InputJsonValue,
        attempts: 0,
        lastError: null,
        cancelledAt: null,
        completedAt: null,
        startedAt: null,
        createdById: adminId || existing.createdById,
      },
    });
    return existing.id;
  }
  const created = await scheduleTask({
    type,
    targetType: 'Drop',
    targetId: dropId,
    payload,
    runAt,
    dedupeKey,
    createdById: adminId || null,
  });
  return created.id;
}
