import { NextResponse } from 'next/server';
import { AppEnvironmentSchema, HealthResponseSchema } from '@arovyannt/contracts';
import { nowUtcIso } from '@arovyannt/utils';
import { checkPublicReaderReadiness } from '../../../lib/public-content';

export const dynamic = 'force-dynamic';

/**
 * Public-safe health probe for `apps/web`.
 * - Reports `'not_configured'` with zero DB calls when `CMS_READER_DATABASE_URL` is absent.
 * - Verifies connectivity & `get_db_env_marker()` via the singleton read-only pool when set.
 * - Never exposes database URLs, credentials, marker values, or internal error details.
 */
export async function GET() {
  const rawEnv = process.env.APP_ENV ?? 'development';
  const parsedEnv = AppEnvironmentSchema.safeParse(rawEnv);
  const environment = parsedEnv.success ? parsedEnv.data : 'development';
  const database = await checkPublicReaderReadiness();

  const payload = HealthResponseSchema.parse({
    status: database === 'down' ? 'degraded' : 'ok',
    service: 'web',
    environment,
    version: process.env.APP_VERSION ?? '0.1.0',
    timestamp: nowUtcIso(),
    checks: {
      app: 'ok',
      database,
    },
  });

  return NextResponse.json(payload, {
    status: database === 'down' ? 503 : 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
