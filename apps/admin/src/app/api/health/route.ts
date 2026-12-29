import { NextResponse } from 'next/server';
import { HealthResponseSchema } from '@arovyannt/contracts';
import { checkDatabaseReadiness } from '@arovyannt/db';
import { nowUtcIso } from '@arovyannt/utils';

export const dynamic = 'force-dynamic';

/**
 * Public-safe admin health probe.
 * Exposes status enum only — never database URLs, credentials, account counts, or stack traces.
 */
export async function GET() {
  const database = await checkDatabaseReadiness();
  const env = process.env.APP_ENV;
  const environment =
    env === 'preview' || env === 'staging' || env === 'production' || env === 'test'
      ? env
      : ('development' as const);

  const payload = HealthResponseSchema.parse({
    status: database === 'down' ? 'degraded' : 'ok',
    service: 'admin',
    environment,
    version: process.env.APP_VERSION ?? '0.1.0',
    timestamp: nowUtcIso(),
    checks: {
      app: 'ok',
      database,
    },
  });

  return NextResponse.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
