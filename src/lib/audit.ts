import { prisma } from '@/lib/db';

export async function logActivity(input: {
  adminId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await prisma.activityLog.create({
      data: {
        adminId: input.adminId || null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId || null,
        summary: input.summary,
        metadata: (input.metadata || undefined) as never,
      },
    });
  } catch (e) {
    console.error('activity log failed', e);
  }
}
