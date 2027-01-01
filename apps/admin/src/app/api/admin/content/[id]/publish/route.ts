import type { NextRequest } from 'next/server';
import { publishContentRevision } from '@arovyannt/auth';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { apiError, apiOk, requireApiAuth } from '../../../../../../lib/admin-context';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db, actor, guard } = await requireApiAuth(req);
    const { id } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;
    const env = getAdminRuntimeEnv();
    // Service enforces permission (`content:publish_ordinary`/`_urgent`/`_legal`), D-35 re-auth tier,
    // typed acknowledgement phrases, approval/quorum payload hash binding, and legal archive writes.
    const result = await publishContentRevision(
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
