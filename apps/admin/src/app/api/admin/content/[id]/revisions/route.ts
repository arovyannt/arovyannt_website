import type { NextRequest } from 'next/server';
import { saveContentDraftRevision } from '@arovyannt/auth';
import { apiError, apiOk, requireApiAuth } from '../../../../../../lib/admin-context';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db, actor } = await requireApiAuth(req, { permission: 'content:write' });
    const { id } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;
    const result = await saveContentDraftRevision(db, actor, { ...body, contentItemId: id });
    return apiOk(result, 201);
  } catch (err) {
    return apiError(err);
  }
}
