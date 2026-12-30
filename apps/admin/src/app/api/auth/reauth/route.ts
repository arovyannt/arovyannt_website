import { type NextRequest } from 'next/server';
import { consumeRateLimit, reauthenticateSession } from '@arovyannt/auth';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  getAdminGuard,
  getClientIp,
} from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const guard = await getAdminGuard({ touchActivity: false });
    if (
      (guard.status !== 'locked' &&
        guard.status !== 'ok' &&
        guard.status !== 'mfa_verify_required') ||
      !guard.userId ||
      !guard.sessionId
    ) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Authentication required.',
        statusCode: 401,
      });
    }

    const ip = getClientIp(req);
    const limit = await consumeRateLimit(
      guard.db,
      `reauth:${guard.userId}:${ip}`,
      8,
      15 * 60 * 1000,
    );
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many re-authentication attempts.',
        statusCode: 429,
      });
    }

    const body = (await req.json()) as { password?: string; totpCode?: string };
    if (!body.password || typeof body.password !== 'string') {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Password is required.',
        statusCode: 400,
      });
    }

    const { freshUntil, routineFreshUntil, criticalFreshUntil } = await reauthenticateSession(
      guard.db,
      guard.sessionId,
      guard.userId,
      body.password,
      body.totpCode,
    );
    return apiOk({
      unlocked: true,
      freshUntil: freshUntil.toISOString(),
      routineFreshUntil: routineFreshUntil.toISOString(),
      criticalFreshUntil: criticalFreshUntil.toISOString(),
    });
  } catch (err) {
    return apiError(err);
  }
}
