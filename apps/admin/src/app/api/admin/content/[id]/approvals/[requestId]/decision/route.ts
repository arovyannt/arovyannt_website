import type { NextRequest } from 'next/server';
import { submitContentApprovalDecision } from '@arovyannt/auth';
import { apiError, apiOk, requireApiAuth } from '../../../../../../../../lib/admin-context';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; requestId: string }> },
) {
  try {
    const { db, actor } = await requireApiAuth(req, { permission: 'content:approve_ordinary' });
    const { requestId } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;
    const result = await submitContentApprovalDecision(db, actor, { ...body, requestId });
    return apiOk(result);
  } catch (err) {
    return apiError(err);
  }
}
