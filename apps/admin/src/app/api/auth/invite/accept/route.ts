import { type NextRequest } from 'next/server';
import { acceptInvitation, consumeRateLimit, createServerSession } from '@arovyannt/auth';
import { AcceptInvitationInputSchema } from '@arovyannt/contracts';
import { getDb } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  getClientIp,
  setSessionCookie,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const db = await getDb();
    const ip = getClientIp(req);
    const limit = await consumeRateLimit(db, `invite:${ip}`, 10, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many invitation attempts.',
        statusCode: 429,
      });
    }

    const body = AcceptInvitationInputSchema.safeParse(await req.json());
    if (!body.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: body.error.issues[0]?.message ?? 'Invalid input.',
        statusCode: 400,
      });
    }

    const created = await acceptInvitation(db, body.data.token, body.data.name, body.data.password);
    const ses = await createServerSession(db, created.userId, {
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') ?? undefined,
      mfaVerified: false,
    });

    const res = apiOk({ nextStep: '/mfa/enroll', email: created.email }, 201);
    setSessionCookie(res, ses.rawToken, ses.expiresAt);
    return res;
  } catch (err) {
    return apiError(err);
  }
}
