import type { NextRequest } from 'next/server';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, requireApiAuth } from '../../../../../lib/admin-context';
import { getContentDetail } from '../../../../../lib/cms-queries';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db } = await requireApiAuth(req, { permission: 'content:read' });
    const { id } = await context.params;
    const detail = await getContentDetail(db, id);
    if (!detail) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Content item not found.',
        statusCode: 404,
      });
    }
    return apiOk(detail);
  } catch (err) {
    return apiError(err);
  }
}
