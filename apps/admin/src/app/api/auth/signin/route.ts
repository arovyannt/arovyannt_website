import { type NextRequest } from 'next/server';
import { authenticateWithPassword, consumeRateLimit } from '@arovyannt/auth';
import { SignInInputSchema } from '@arovyannt/contracts';
import { getDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  getClientIp,
  setSessionCookie,
} from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const db = await getDb();
    const ip = getClientIp(req);
    const limit = await consumeRateLimit(db, `signin:${ip}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many sign-in attempts. Try again later.',
        statusCode: 429,
      });
    }

    const body = SignInInputSchema.safeParse(await req.json());
    if (!body.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: body.error.issues[0]?.message ?? 'Invalid input.',
        statusCode: 400,
      });
    }

    const ses = await authenticateWithPassword(db, body.data.email, body.data.password, {
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') ?? undefined,
    });

    const nextStep = ses.twoFactorEnabled ? '/mfa/verify' : '/mfa/enroll';
    const res = apiOk({ nextStep, twoFactorEnabled: ses.twoFactorEnabled });
    setSessionCookie(res, ses.rawToken, ses.expiresAt);
    return res;
  } catch (err) {
    return apiError(err);
  }
}
