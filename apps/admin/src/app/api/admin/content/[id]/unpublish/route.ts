import type { NextRequest } from 'next/server';
import { unpublishContent } from '@arovyannt/auth';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { apiError, apiOk, requireApiAuth } from '../../../../../../lib/admin-context';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, { permission: 'content:unpublish' });
    const { id } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;
    const env = getAdminRuntimeEnv();
    const result = await unpublishContent(
      db,
      actor,
      { ...body, contentItemId: id },
      { envMarker: env.expectedDbEnvMarker, sessionGuard: guard },
    );
    return apiOk(result);
  } catch (err) {
    return apiError(err);
  }
}
