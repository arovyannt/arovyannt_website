import type { NextRequest } from 'next/server';
import { scheduleContentPublication } from '@arovyannt/auth';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { apiError, apiOk, requireApiAuth } from '../../../../../../lib/admin-context';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db, actor } = await requireApiAuth(req, {
      permission: 'content:schedule',
      operationKey: 'content.schedule',
    });
    const { id } = await context.params;
    const body = (await req.json()) as Record<string, unknown>;
    const env = getAdminRuntimeEnv();
    const result = await scheduleContentPublication(
      db,
      actor,
      { ...body, contentItemId: id },
      { envMarker: env.expectedDbEnvMarker },
    );
    return apiOk(result, 201);
  } catch (err) {
    return apiError(err);
  }
}
