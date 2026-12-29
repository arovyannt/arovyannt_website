import { and, eq, isNull, sql } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assertCriticalConfirmation,
  listSessionsForUser,
  regenerateRecoveryCodes,
  revokeOtherSessions,
  revokeSessionById,
} from '@arovyannt/auth';
import { SESSION_POLICY } from '@arovyannt/contracts';
import { getAdminRuntimeEnv, mfaRecoveryCodes } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, clearSessionCookie, requireApiAuth } from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

const SecurityMutationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('revoke_session'),
    sessionId: z.string().min(1).max(128),
  }),
  z.object({
    action: z.literal('revoke_other_sessions'),
  }),
  z.object({
    action: z.literal('regenerate_recovery_codes'),
    confirmationPhrase: z.string(),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'settings:security:manage',
    });

    const [activeSessions, recoveryRow] = await Promise.all([
      listSessionsForUser(db, actor.userId),
      db
        .select({ remaining: sql<number>`count(*)::int` })
        .from(mfaRecoveryCodes)
        .where(and(eq(mfaRecoveryCodes.userId, actor.userId), isNull(mfaRecoveryCodes.usedAt))),
    ]);

    const runtime = getAdminRuntimeEnv();

    return apiOk({
      email: actor.email,
      twoFactorEnabled: Boolean(guard.twoFactorEnabled),
      isFresh: Boolean(guard.isFresh),
      unusedRecoveryCodes: Number(recoveryRow[0]?.remaining ?? 0),
      googleConfigured: runtime.googleConfigured,
      policy: {
        inactivityMinutes: Math.round(SESSION_POLICY.inactivityTimeoutMs / 60_000),
        absoluteExpiryHours: Math.round(SESSION_POLICY.absoluteExpiryMs / 3_600_000),
        freshAuthMinutes: Math.round(SESSION_POLICY.freshAuthWindowMs / 60_000),
        totpMaxFailedAttempts: SESSION_POLICY.totpMaxFailedAttempts,
      },
      sessions: activeSessions.map((s) => ({
        ...s,
        isCurrent: s.id === guard.sessionId,
      })),
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'settings:security:manage',
    });
    const parsed = SecurityMutationSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid security request.',
        statusCode: 400,
      });
    }

    if (parsed.data.action === 'revoke_session') {
      const revoked = await revokeSessionById(db, actor.userId, parsed.data.sessionId);
      const signedOutCurrent = parsed.data.sessionId === guard.sessionId;
      const res = apiOk({ revoked, signedOutCurrent });
      if (signedOutCurrent) clearSessionCookie(res);
      return res;
    }

    if (parsed.data.action === 'revoke_other_sessions') {
      if (!guard.sessionId) {
        throw new AppError({
          code: 'UNAUTHORIZED',
          message: 'No active session.',
          statusCode: 401,
        });
      }
      const revokedCount = await revokeOtherSessions(db, actor.userId, guard.sessionId);
      return apiOk({ revokedCount });
    }

    if (parsed.data.action === 'regenerate_recovery_codes') {
      await requireApiAuth(req, {
        permission: 'settings:security:manage',
        requireFresh: true,
      });
      assertCriticalConfirmation(parsed.data.confirmationPhrase);
      const res = await regenerateRecoveryCodes(db, actor.userId);
      return apiOk({ recoveryCodes: res.recoveryCodes });
    }

    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Unsupported security action.',
      statusCode: 400,
    });
  } catch (err) {
    return apiError(err);
  }
}
