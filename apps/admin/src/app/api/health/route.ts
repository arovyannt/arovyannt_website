import { NextResponse } from 'next/server';
import { AppEnvironmentSchema, HealthResponseSchema } from '@arovyannt/contracts';
import { nowUtcIso } from '@arovyannt/utils';

export const dynamic = 'force-dynamic';

export function GET() {
  const rawEnv = process.env.APP_ENV ?? 'development';
  const parsedEnv = AppEnvironmentSchema.safeParse(rawEnv);
  const environment = parsedEnv.success ? parsedEnv.data : 'development';

  const payload = HealthResponseSchema.parse({
    status: 'ok',
    service: 'admin',
    environment,
    version: process.env.APP_VERSION ?? '0.1.0',
    timestamp: nowUtcIso(),
    checks: {
      app: 'ok',
      database: 'not_configured',
    },
  });

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  });
}
