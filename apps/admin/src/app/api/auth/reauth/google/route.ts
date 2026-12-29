import { and, eq } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { consumeRateLimit, generateOpaqueToken, sha256Hex } from '@arovyannt/auth';
import { accounts, getAdminRuntimeEnv, verifications } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  REAUTH_BIND_COOKIE,
  apiError,
  apiOk,
  assertTrustedOrigin,
  getAdminGuard,
  getClientIp,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

/**
 * Binds a pending Google OAuth re-authentication strictly to the currently locked
 * server-side session (`sessionId`, `userId`, `email`). Prevents account switching
 * during session-lock unlock.
 */
export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const guard = await getAdminGuard({ touchActivity: false });
    if (guard.status !== 'locked' || !guard.userId || !guard.sessionId || !guard.email) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'No locked session available for re-authentication.',
        statusCode: 401,
      });
    }

    const runtime = getAdminRuntimeEnv();
    if (!runtime.googleConfigured) {
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'Google re-authentication is not configured.',
        statusCode: 403,
      });
    }

    const [googleAccount] = await guard.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, guard.userId), eq(accounts.providerId, 'google')))
      .limit(1);
    if (!googleAccount) {
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'No Google account is linked to this locked session.',
        statusCode: 403,
      });
    }

    const ip = getClientIp(req);
    const limit = await consumeRateLimit(
      guard.db,
      `reauth-google:${guard.userId}:${ip}`,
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

    const rawBind = generateOpaqueToken(32);
    const bindHash = sha256Hex(rawBind);
    const identifier = `reauth-bind:${guard.sessionId}`;
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await guard.db.transaction(async (tx) => {
      await tx.delete(verifications).where(eq(verifications.identifier, identifier));
      await tx.insert(verifications).values({
        id: `rab_${crypto.randomUUID().replace(/-/g, '')}`,
        identifier,
        value: JSON.stringify({
          bindHash,
          sessionId: guard.sessionId,
          userId: guard.userId,
          email: guard.email!.toLowerCase(),
        }),
        expiresAt,
      });
    });

    const res = apiOk({ ready: true });
    res.cookies.set(REAUTH_BIND_COOKIE, rawBind, {
      httpOnly: true,
      sameSite: 'lax',
      secure: runtime.baseUrl.startsWith('https://'),
      path: '/',
      maxAge: 600,
    });
    return res;
  } catch (err) {
    return apiError(err);
  }
}
