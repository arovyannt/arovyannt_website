import { type NextRequest } from 'next/server';
import { completeMfaChallenge, consumeRateLimit } from '@arovyannt/auth';
import { RecoveryCodeSchema, TotpCodeSchema } from '@arovyannt/contracts';
import { AppError } from '@arovyannt/utils';
import {
  REAUTH_RETURN_COOKIE,
  apiError,
  apiOk,
  assertTrustedOrigin,
  getAdminGuard,
  getClientIp,
  sanitizeWorkflowReturnPath,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const guard = await getAdminGuard({ touchActivity: false });
    if (
      (guard.status !== 'mfa_verify_required' && guard.status !== 'ok') ||
      !guard.userId ||
      !guard.sessionId
    ) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Primary sign-in required first.',
        statusCode: 401,
      });
    }

    const ip = getClientIp(req);
    const limit = await consumeRateLimit(guard.db, `mfa:${guard.userId}:${ip}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many MFA attempts. Try again later.',
        statusCode: 429,
      });
    }

    const raw = (await req.json()) as { code?: string; mode?: 'totp' | 'recovery' };
    const mode = raw.mode === 'recovery' ? 'recovery' : 'totp';
    const parsed =
      mode === 'recovery'
        ? RecoveryCodeSchema.safeParse(raw.code)
        : TotpCodeSchema.safeParse(raw.code);

    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid code.',
        statusCode: 400,
      });
    }

    await completeMfaChallenge(guard.db, guard.userId, guard.sessionId, parsed.data, mode, {
      policy: guard.policy,
      actorRole: guard.roles?.[0],
    });
    const rawReturn = req.cookies.get(REAUTH_RETURN_COOKIE)?.value;
    const safeReturn = sanitizeWorkflowReturnPath(rawReturn);
    const res = apiOk({ verified: true, nextStep: safeReturn ?? '/' });
    if (rawReturn !== undefined) {
      res.cookies.set(REAUTH_RETURN_COOKIE, '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
      });
    }
    return res;
  } catch (err) {
    return apiError(err);
  }
}
