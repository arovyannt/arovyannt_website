import { eq } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { searchAuditEvents } from '@arovyannt/auth';
import { AuditActionCategorySchema, AuditOutcomeSchema } from '@arovyannt/contracts';
import { auditRevisions } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, requireApiAuth } from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { db } = await requireApiAuth(req, { permission: 'audit:events:read' });
    const params = req.nextUrl.searchParams;

    const revisionId = params.get('revisionId');
    if (revisionId) {
      const [revision] = await db
        .select()
        .from(auditRevisions)
        .where(eq(auditRevisions.id, revisionId))
        .limit(1);
      if (!revision) {
        throw new AppError({
          code: 'NOT_FOUND',
          message: 'Audit revision snapshot not found.',
          statusCode: 404,
        });
      }
      return apiOk({ revision });
    }

    const catRaw = params.get('category');
    const outRaw = params.get('outcome');
    const category = catRaw ? AuditActionCategorySchema.safeParse(catRaw) : null;
    const outcome = outRaw ? AuditOutcomeSchema.safeParse(outRaw) : null;

    const page = Number.parseInt(params.get('page') ?? '1', 10);
    const pageSize = Number.parseInt(params.get('pageSize') ?? '25', 10);

    const results = await searchAuditEvents(db, {
      actorId: params.get('actorId') || undefined,
      action: params.get('action') || undefined,
      category: category?.success ? category.data : undefined,
      entityType: params.get('entityType') || undefined,
      outcome: outcome?.success ? outcome.data : undefined,
      fromUtc: params.get('fromUtc') || undefined,
      toUtc: params.get('toUtc') || undefined,
      q: params.get('q') || undefined,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 25,
    });

    return apiOk(results);
  } catch (err) {
    return apiError(err);
  }
}
