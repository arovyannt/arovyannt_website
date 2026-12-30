import { and, eq, isNull, sql } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  assertCriticalConfirmation,
  getEffectiveSessionPolicy,
  listSessionsForUser,
  regenerateRecoveryCodes,
  revokeOtherSessions,
  revokeSessionById,
  updateSessionPolicy,
} from '@arovyannt/auth';
import { getAdminRuntimeEnv, mfaRecoveryCodes } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertGuardAccess,
  clearSessionCookie,
  requireApiAuth,
} from '../../../../lib/admin-context';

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
  z.object({
    action: z.literal('update_session_policy'),
    inactivityTimeoutMinutes: z.number().int().min(1).max(60),
    absoluteExpiryHours: z.number().int().min(1).max(24),
    routineFreshAuthWindowMinutes: z.number().int().min(1).max(60),
    criticalFreshAuthWindowMinutes: z.number().int().min(1).max(15),
    totpMaxFailedAttempts: z.number().int().min(3).max(10),
    totpLockoutMinutes: z.number().int().min(5).max(60),
    confirmationPhrase: z.string(),
    reason: z.string().trim().min(5).max(500),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'settings:security:manage',
    });

    const [activeSessions, recoveryRow, policy] = await Promise.all([
      listSessionsForUser(db, actor.userId),
      db
        .select({ remaining: sql<number>`count(*)::int` })
        .from(mfaRecoveryCodes)
        .where(and(eq(mfaRecoveryCodes.userId, actor.userId), isNull(mfaRecoveryCodes.usedAt))),
      guard.policy ? Promise.resolve(guard.policy) : getEffectiveSessionPolicy(db),
    ]);

    const runtime = getAdminRuntimeEnv();

    return apiOk({
      email: actor.email,
      twoFactorEnabled: Boolean(guard.twoFactorEnabled),
      isFresh: Boolean(guard.isCriticalFresh),
      isRoutineFresh: Boolean(guard.isRoutineFresh),
      isCriticalFresh: Boolean(guard.isCriticalFresh),
      canManagePolicy: Boolean(guard.permissions?.has('governance:policies:manage')),
      unusedRecoveryCodes: Number(recoveryRow[0]?.remaining ?? 0),
      googleConfigured: runtime.googleConfigured,
      policy: {
        inactivityMinutes: policy.inactivityTimeoutMinutes,
        absoluteExpiryHours: policy.absoluteExpiryHours,
        routineFreshAuthMinutes: policy.routineFreshAuthWindowMinutes,
        criticalFreshAuthMinutes: policy.criticalFreshAuthWindowMinutes,
        freshAuthMinutes: policy.criticalFreshAuthWindowMinutes,
        totpMaxFailedAttempts: policy.totpMaxFailedAttempts,
        totpLockoutMinutes: policy.totpLockoutMinutes,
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
      await assertGuardAccess(db, guard, actor, {
        permission: 'settings:security:manage',
        operationKey: 'security.recovery_codes.regenerate',
      });
      assertCriticalConfirmation(parsed.data.confirmationPhrase);
      const res = await regenerateRecoveryCodes(db, actor.userId);
      return apiOk({ recoveryCodes: res.recoveryCodes });
    }

    if (parsed.data.action === 'update_session_policy') {
      await assertGuardAccess(db, guard, actor, {
        permission: 'governance:policies:manage',
        operationKey: 'security.session_policy.update',
      });
      const res = await updateSessionPolicy(db, actor, {
        inactivityTimeoutMinutes: parsed.data.inactivityTimeoutMinutes,
        absoluteExpiryHours: parsed.data.absoluteExpiryHours,
        routineFreshAuthWindowMinutes: parsed.data.routineFreshAuthWindowMinutes,
        criticalFreshAuthWindowMinutes: parsed.data.criticalFreshAuthWindowMinutes,
        totpMaxFailedAttempts: parsed.data.totpMaxFailedAttempts,
        totpLockoutMinutes: parsed.data.totpLockoutMinutes,
        confirmationPhrase: parsed.data.confirmationPhrase,
        reason: parsed.data.reason,
      });
      return apiOk({
        policy: {
          inactivityMinutes: res.policy.inactivityTimeoutMinutes,
          absoluteExpiryHours: res.policy.absoluteExpiryHours,
          routineFreshAuthMinutes: res.policy.routineFreshAuthWindowMinutes,
          criticalFreshAuthMinutes: res.policy.criticalFreshAuthWindowMinutes,
          freshAuthMinutes: res.policy.criticalFreshAuthWindowMinutes,
          totpMaxFailedAttempts: res.policy.totpMaxFailedAttempts,
          totpLockoutMinutes: res.policy.totpLockoutMinutes,
        },
      });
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
