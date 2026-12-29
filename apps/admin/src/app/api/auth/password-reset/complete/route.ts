import { type NextRequest } from 'next/server';
import { completePasswordReset, consumeRateLimit } from '@arovyannt/auth';
import { CompletePasswordResetInputSchema } from '@arovyannt/contracts';
import { getDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  clearSessionCookie,
  getClientIp,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const db = await getDb();
    const ip = getClientIp(req);
    const limit = await consumeRateLimit(db, `pwreset-complete:${ip}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many attempts. Try again later.',
        statusCode: 429,
      });
    }

    const body = CompletePasswordResetInputSchema.safeParse(await req.json());
    if (!body.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: body.error.issues[0]?.message ?? 'Invalid input.',
        statusCode: 400,
      });
    }

    await completePasswordReset(db, body.data.token, body.data.password);
    const res = apiOk({ reset: true });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    return apiError(err);
  }
}
