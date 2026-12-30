import { type NextRequest } from 'next/server';
import { consumeRateLimit, createPasswordResetToken } from '@arovyannt/auth';
import { RequestPasswordResetInputSchema } from '@arovyannt/contracts';
import { getAdminRuntimeEnv, getDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  getClientIp,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const db = await getDb();
    const ip = getClientIp(req);
    const limit = await consumeRateLimit(db, `pwreset:${ip}`, 5, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many reset requests. Try again later.',
        statusCode: 429,
      });
    }

    const body = RequestPasswordResetInputSchema.safeParse(await req.json());
    if (!body.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Enter a valid email address.',
        statusCode: 400,
      });
    }

    const { baseUrl } = getAdminRuntimeEnv();
    await createPasswordResetToken(db, body.data.email, { baseUrl });
    // Uniform response prevents account enumeration.
    return apiOk({
      message: 'If the email is eligible, a single-use reset link has been queued.',
    });
  } catch (err) {
    return apiError(err);
  }
}
