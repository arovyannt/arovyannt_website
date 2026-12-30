import 'server-only';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm';
import {
  ROLE_LABELS,
  SESSION_POLICY,
  SessionPolicyConfigSchema,
  UpdateSessionPolicyInputSchema,
  getRequiredReauthTier,
  type PermissionKey,
  type ReauthTier,
  type RoleKey,
  type SessionPolicyConfig,
  type UpdateSessionPolicyInput,
} from '@arovyannt/contracts';
import {
  accounts,
  appSettings,
  emailAllowlist,
  getAdminRuntimeEnv,
  invitations,
  mfaRecoveryCodes,
  sessions,
  twoFactor,
  userRoles,
  users,
  verifications,
  type AppDb,
} from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';
import {
  buildTotpUri,
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  sha256Hex,
  verifyTotpCode,
} from './crypto';
import {
  buildInvitationEmailContent,
  buildPasswordResetEmailContent,
  type EmailSendResult,
} from './email';
import { enqueueNotification } from './notifications';
import {
  assertCriticalConfirmation,
  getEffectivePermissions,
  getUserRoles,
  requirePermission,
  type ActorContext,
} from './rbac';

export const ADMIN_SESSION_COOKIE = 'arovyannt_admin_session';

async function getPrimaryActorRole(db: AppDb, userId: string): Promise<string> {
  const assigned = await getUserRoles(db, userId);
  return assigned[0] ?? 'unknown';
}

function getEncryptionKey(): string {
  const runtime = getAdminRuntimeEnv();
  return runtime.encryptionKey || 'dev-only-ephemeral-enc-key-not-for-production-32c';
}

export interface EffectiveSessionPolicy extends SessionPolicyConfig {
  inactivityTimeoutMs: number;
  absoluteExpiryMs: number;
  routineFreshAuthWindowMs: number;
  criticalFreshAuthWindowMs: number;
  totpLockoutMs: number;
}

function toEffectivePolicy(config: SessionPolicyConfig): EffectiveSessionPolicy {
  return {
    ...config,
    inactivityTimeoutMs: config.inactivityTimeoutMinutes * 60 * 1000,
    absoluteExpiryMs: config.absoluteExpiryHours * 60 * 60 * 1000,
    routineFreshAuthWindowMs: config.routineFreshAuthWindowMinutes * 60 * 1000,
    criticalFreshAuthWindowMs: config.criticalFreshAuthWindowMinutes * 60 * 1000,
    totpLockoutMs: config.totpLockoutMinutes * 60 * 1000,
  };
}

/**
 * Loads the active session & tiered re-authentication policy from `app_settings['security.session_policy']`.
 * Backward-compatible with legacy `{ freshAuthWindowMinutes }` records (maps to critical window,
 * keeping routine window at 40m unless explicitly configured) and fails safely to D-35 defaults.
 */
export async function getEffectiveSessionPolicy(db: AppDb): Promise<EffectiveSessionPolicy> {
  const defaults: SessionPolicyConfig = {
    inactivityTimeoutMinutes: Math.round(SESSION_POLICY.inactivityTimeoutMs / 60_000),
    absoluteExpiryHours: Math.round(SESSION_POLICY.absoluteExpiryMs / 3_600_000),
    routineFreshAuthWindowMinutes: Math.round(SESSION_POLICY.routineFreshAuthWindowMs / 60_000),
    criticalFreshAuthWindowMinutes: Math.round(SESSION_POLICY.criticalFreshAuthWindowMs / 60_000),
    totpMaxFailedAttempts: SESSION_POLICY.totpMaxFailedAttempts,
    totpLockoutMinutes: Math.round(SESSION_POLICY.totpLockoutMs / 60_000),
  };

  try {
    const [row] = await db
      .select({ valueJson: appSettings.valueJson })
      .from(appSettings)
      .where(eq(appSettings.key, 'security.session_policy'))
      .limit(1);

    if (!row?.valueJson || typeof row.valueJson !== 'object') {
      return toEffectivePolicy(defaults);
    }
    const raw = row.valueJson as Record<string, unknown>;
    const legacyCritical =
      typeof raw.freshAuthWindowMinutes === 'number' ? raw.freshAuthWindowMinutes : undefined;
    const criticalMinutes =
      typeof raw.criticalFreshAuthWindowMinutes === 'number'
        ? raw.criticalFreshAuthWindowMinutes
        : (legacyCritical ?? defaults.criticalFreshAuthWindowMinutes);
    const routineMinutes =
      typeof raw.routineFreshAuthWindowMinutes === 'number'
        ? raw.routineFreshAuthWindowMinutes
        : Math.max(defaults.routineFreshAuthWindowMinutes, criticalMinutes);

    const parsed = SessionPolicyConfigSchema.safeParse({
      inactivityTimeoutMinutes: raw.inactivityTimeoutMinutes ?? defaults.inactivityTimeoutMinutes,
      absoluteExpiryHours: raw.absoluteExpiryHours ?? defaults.absoluteExpiryHours,
      routineFreshAuthWindowMinutes: routineMinutes,
      criticalFreshAuthWindowMinutes: criticalMinutes,
      totpMaxFailedAttempts: raw.totpMaxFailedAttempts ?? defaults.totpMaxFailedAttempts,
      totpLockoutMinutes: raw.totpLockoutMinutes ?? defaults.totpLockoutMinutes,
    });
    return toEffectivePolicy(parsed.success ? parsed.data : defaults);
  } catch {
    return toEffectivePolicy(defaults);
  }
}

/**
 * Updates `app_settings['security.session_policy']` under strict authorization (`governance:policies:manage`),
 * typed `I CONFIRM` confirmation, audit reason, and before/after audit logging.
 * Note: Database-level trigger `trg_protect_critical_app_settings` protects this row from
 * runtime roles on live PostgreSQL until an owner-approved change mechanism is applied.
 */
export async function updateSessionPolicy(
  db: AppDb,
  actor: ActorContext,
  input: UpdateSessionPolicyInput,
): Promise<{ policy: EffectiveSessionPolicy }> {
  await requirePermission(db, actor, 'governance:policies:manage');
  assertCriticalConfirmation(input.confirmationPhrase);

  const parsed = UpdateSessionPolicyInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message ?? 'Invalid session policy configuration.',
      statusCode: 400,
    });
  }

  const before = await getEffectiveSessionPolicy(db);
  const nextConfig: SessionPolicyConfig = {
    inactivityTimeoutMinutes: parsed.data.inactivityTimeoutMinutes,
    absoluteExpiryHours: parsed.data.absoluteExpiryHours,
    routineFreshAuthWindowMinutes: parsed.data.routineFreshAuthWindowMinutes,
    criticalFreshAuthWindowMinutes: parsed.data.criticalFreshAuthWindowMinutes,
    totpMaxFailedAttempts: parsed.data.totpMaxFailedAttempts,
    totpLockoutMinutes: parsed.data.totpLockoutMinutes,
  };

  try {
    await db
      .insert(appSettings)
      .values({
        key: 'security.session_policy',
        valueJson: {
          ...nextConfig,
          // Keep legacy field aligned with the stricter critical window.
          freshAuthWindowMinutes: nextConfig.criticalFreshAuthWindowMinutes,
        },
        description:
          'Server-enforced session expiry and tiered re-authentication windows (D-30, D-35).',
        isProtected: true,
        updatedByUserId: actor.userId,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          valueJson: {
            ...nextConfig,
            freshAuthWindowMinutes: nextConfig.criticalFreshAuthWindowMinutes,
          },
          updatedByUserId: actor.userId,
          updatedAt: new Date(),
        },
      });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('Protected setting')) {
      throw new AppError({
        code: 'FORBIDDEN',
        message:
          'Session policy is locked against runtime edits by database protection. Apply an owner-approved database update to modify it.',
        statusCode: 403,
      });
    }
    throw err;
  }

  const after = toEffectivePolicy(nextConfig);
  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: 'security.session_policy_updated',
    outcome: 'success',
    entityType: 'app_setting',
    entityId: 'security.session_policy',
    before: {
      inactivityTimeoutMinutes: before.inactivityTimeoutMinutes,
      absoluteExpiryHours: before.absoluteExpiryHours,
      routineFreshAuthWindowMinutes: before.routineFreshAuthWindowMinutes,
      criticalFreshAuthWindowMinutes: before.criticalFreshAuthWindowMinutes,
      totpMaxFailedAttempts: before.totpMaxFailedAttempts,
      totpLockoutMinutes: before.totpLockoutMinutes,
    },
    after: nextConfig,
    metadata: { reason: parsed.data.reason },
  });

  return { policy: after };
}

export function isSessionFreshForTier(guard: SessionGuardResult, tier: ReauthTier): boolean {
  if (guard.status !== 'ok') return false;
  if (tier === 'routine') {
    return Boolean(guard.isRoutineFresh);
  }
  return Boolean(guard.isCriticalFresh);
}

export function isSessionFreshForOperation(
  guard: SessionGuardResult,
  operationKey: string,
): boolean {
  return isSessionFreshForTier(guard, getRequiredReauthTier(operationKey));
}

export interface SessionGuardResult {
  status:
    | 'ok'
    | 'unauthenticated'
    | 'suspended'
    | 'not_allowlisted'
    | 'expired'
    | 'locked'
    | 'mfa_enroll_required'
    | 'mfa_verify_required';
  sessionId?: string;
  userId?: string;
  email?: string;
  name?: string;
  roles?: string[];
  permissions?: Set<PermissionKey>;
  /** Fail-closed alias — strictly equals `isCriticalFresh` (5-minute default). */
  isFresh?: boolean;
  /** Valid for routine sensitive operations only (40-minute default). */
  isRoutineFresh?: boolean;
  /** Valid for critical governance, director privilege & policy operations (5-minute default). */
  isCriticalFresh?: boolean;
  routineFreshUntil?: Date | null;
  criticalFreshUntil?: Date | null;
  policy?: EffectiveSessionPolicy;
  twoFactorEnabled?: boolean;
}

export async function createServerSession(
  db: AppDb,
  userId: string,
  options: {
    ipAddress?: string;
    userAgent?: string;
    mfaVerified?: boolean;
    nowMs?: number;
  } = {},
): Promise<{ sessionId: string; rawToken: string; expiresAt: Date }> {
  const policy = await getEffectiveSessionPolicy(db);
  const nowMs = options.nowMs ?? Date.now();
  const now = new Date(nowMs);
  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = new Date(nowMs + policy.absoluteExpiryMs);

  await db.insert(sessions).values({
    id: sessionId,
    userId,
    token: tokenHash,
    expiresAt,
    ipAddress: options.ipAddress ?? null,
    userAgent: options.userAgent?.slice(0, 240) ?? null,
    mfaVerifiedAt: options.mfaVerified ? now : null,
    lastActiveAt: now,
    freshUntil: options.mfaVerified ? new Date(nowMs + policy.routineFreshAuthWindowMs) : null,
  });

  return { sessionId, rawToken, expiresAt };
}

/**
 * Authoritative server-side session evaluation covering:
 * - Active account & server-side email allowlist
 * - Absolute expiry (12h proposed)
 * - Server-enforced 15-minute inactivity lock (independent of browser polling!)
 * - Mandatory application MFA (applies uniformly to BOTH password & Google OAuth!)
 * - Optional fresh-auth window (5m proposed) for critical operations
 */
export async function evaluateAdminSession(
  db: AppDb,
  rawToken: string | undefined,
  options: { nowMs?: number; touchActivity?: boolean } = {},
): Promise<SessionGuardResult> {
  if (!rawToken) return { status: 'unauthenticated' };
  const nowMs = options.nowMs ?? Date.now();
  const now = new Date(nowMs);
  const tokenHash = sha256Hex(rawToken);

  // Single JOIN loads session, user, and allowlist together alongside session policy.
  const [joinedRows, policy] = await Promise.all([
    db
      .select({
        sesId: sessions.id,
        sesUserId: sessions.userId,
        sesExpiresAt: sessions.expiresAt,
        sesMfaVerifiedAt: sessions.mfaVerifiedAt,
        sesLastActiveAt: sessions.lastActiveAt,
        sesLockedAt: sessions.lockedAt,
        sesFreshUntil: sessions.freshUntil,
        userId: users.id,
        userEmail: users.email,
        userName: users.name,
        userStatus: users.status,
        userTwoFactorEnabled: users.twoFactorEnabled,
        allowStatus: emailAllowlist.status,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .leftJoin(emailAllowlist, sql`lower(${users.email}) = lower(${emailAllowlist.email})`)
      .where(eq(sessions.token, tokenHash))
      .limit(1),
    getEffectiveSessionPolicy(db),
  ]);

  const row = joinedRows[0];
  if (!row) return { status: 'unauthenticated' };

  if (row.sesExpiresAt.getTime() <= nowMs) {
    await db.delete(sessions).where(eq(sessions.id, row.sesId));
    return { status: 'expired' };
  }

  if (row.userStatus !== 'active') {
    await db.delete(sessions).where(eq(sessions.userId, row.userId));
    return { status: 'suspended' };
  }

  if (!row.allowStatus || row.allowStatus !== 'allowed') {
    return { status: 'not_allowlisted' };
  }

  // Server-enforced inactivity lock (background refreshes must pass touchActivity: false).
  // Locking explicitly clears cached re-authentication (`freshUntil = null`).
  const inactiveMs = nowMs - row.sesLastActiveAt.getTime();
  if (row.sesLockedAt || inactiveMs > policy.inactivityTimeoutMs) {
    if (!row.sesLockedAt || row.sesFreshUntil !== null) {
      await db
        .update(sessions)
        .set({ lockedAt: row.sesLockedAt ?? now, freshUntil: null, updatedAt: now })
        .where(eq(sessions.id, row.sesId));
    }
    return {
      status: 'locked',
      sessionId: row.sesId,
      userId: row.userId,
      email: row.userEmail,
      name: row.userName,
      isFresh: false,
      isRoutineFresh: false,
      isCriticalFresh: false,
      routineFreshUntil: null,
      criticalFreshUntil: null,
      policy,
      twoFactorEnabled: row.userTwoFactorEnabled,
    };
  }

  const rolesList = await getUserRoles(db, row.userId);
  const perms = await getEffectivePermissions(db, row.userId, rolesList);

  // Mandatory MFA gate — cannot be bypassed by Google OAuth or missing enrollment.
  if (!row.userTwoFactorEnabled) {
    return {
      status: 'mfa_enroll_required',
      sessionId: row.sesId,
      userId: row.userId,
      email: row.userEmail,
      name: row.userName,
      roles: rolesList,
      permissions: perms,
      policy,
      twoFactorEnabled: false,
    };
  }

  if (!row.sesMfaVerifiedAt) {
    return {
      status: 'mfa_verify_required',
      sessionId: row.sesId,
      userId: row.userId,
      email: row.userEmail,
      name: row.userName,
      roles: rolesList,
      permissions: perms,
      policy,
      twoFactorEnabled: true,
    };
  }

  if (options.touchActivity !== false) {
    await Promise.all([
      db
        .update(sessions)
        .set({ lastActiveAt: now, updatedAt: now })
        .where(and(eq(sessions.id, row.sesId), isNull(sessions.lockedAt))),
      db
        .update(users)
        .set({ lastActivityAt: now })
        .where(and(eq(users.id, row.userId), eq(users.status, 'active'))),
    ]);
  }

  const baseMs = row.sesMfaVerifiedAt.getTime();
  const capMs = row.sesFreshUntil?.getTime() ?? 0;
  const hasFreshAnchor = Boolean(row.sesFreshUntil && !row.sesLockedAt);
  const criticalExpiryMs = hasFreshAnchor
    ? Math.min(capMs, baseMs + policy.criticalFreshAuthWindowMs)
    : 0;
  const routineExpiryMs = hasFreshAnchor
    ? Math.min(capMs, baseMs + policy.routineFreshAuthWindowMs)
    : 0;
  const isCriticalFresh = hasFreshAnchor && nowMs < criticalExpiryMs;
  const isRoutineFresh = hasFreshAnchor && nowMs < routineExpiryMs;

  return {
    status: 'ok',
    sessionId: row.sesId,
    userId: row.userId,
    email: row.userEmail,
    name: row.userName,
    roles: rolesList,
    permissions: perms,
    // Fail-closed default alias equals the stricter critical window (5-minute default).
    isFresh: isCriticalFresh,
    isRoutineFresh,
    isCriticalFresh,
    routineFreshUntil: hasFreshAnchor ? new Date(routineExpiryMs) : null,
    criticalFreshUntil: hasFreshAnchor ? new Date(criticalExpiryMs) : null,
    policy,
    twoFactorEnabled: true,
  };
}

export async function authenticateWithPassword(
  db: AppDb,
  email: string,
  password: string,
  meta: { ipAddress?: string; userAgent?: string } = {},
): Promise<{
  sessionId: string;
  rawToken: string;
  expiresAt: Date;
  userId: string;
  twoFactorEnabled: boolean;
}> {
  const normalized = email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);

  if (!user || user.status !== 'active') {
    await recordAuditEvent(db, {
      actorId: user?.id ?? 'anonymous',
      actorRole: 'anonymous',
      category: 'auth',
      action: 'auth.password_signin_failed',
      outcome: 'failure',
      entityType: 'user',
      entityId: user?.id,
      metadata: { reason: 'invalid_credentials_or_inactive' },
    });
    // Generic error resists account enumeration.
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid email or password.',
      statusCode: 401,
    });
  }

  const [allow] = await db
    .select()
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, normalized))
    .limit(1);
  if (!allow || allow.status !== 'allowed') {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid email or password.',
      statusCode: 401,
    });
  }

  const [cred] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, user.id), eq(accounts.providerId, 'credential')))
    .limit(1);

  if (!cred?.password) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid email or password.',
      statusCode: 401,
    });
  }

  const ok = await verifyPassword({ hash: cred.password, password });
  const actorRole = await getPrimaryActorRole(db, user.id);
  if (!ok) {
    await recordAuditEvent(db, {
      actorId: user.id,
      actorRole,
      category: 'auth',
      action: 'auth.password_signin_failed',
      outcome: 'failure',
      entityType: 'user',
      entityId: user.id,
    });
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid email or password.',
      statusCode: 401,
    });
  }

  const ses = await createServerSession(db, user.id, {
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
    mfaVerified: false,
  });

  await recordAuditEvent(db, {
    actorId: user.id,
    actorRole,
    category: 'auth',
    action: 'auth.password_signin_primary_ok',
    outcome: 'success',
    entityType: 'session',
    entityId: ses.sessionId,
  });

  return { ...ses, userId: user.id, twoFactorEnabled: user.twoFactorEnabled };
}

/**
 * Re-authenticates a locked or stale session (password check + clears lock + refreshes `freshUntil`).
 */
export async function reauthenticateSession(
  db: AppDb,
  sessionId: string,
  userId: string,
  password: string,
  totpCode?: string,
  nowMs?: number,
): Promise<{ freshUntil: Date; routineFreshUntil: Date; criticalFreshUntil: Date }> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.status !== 'active') {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Authentication failed.',
      statusCode: 401,
    });
  }
  const [allow] = await db
    .select({ status: emailAllowlist.status })
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, user.email.toLowerCase()))
    .limit(1);
  if (!allow || allow.status !== 'allowed') {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Account is not authorized.',
      statusCode: 403,
    });
  }
  const [cred] = await db
    .select()
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')))
    .limit(1);
  if (!cred?.password || !(await verifyPassword({ hash: cred.password, password }))) {
    throw new AppError({ code: 'UNAUTHORIZED', message: 'Invalid password.', statusCode: 401 });
  }

  if (user.twoFactorEnabled) {
    if (!totpCode) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Authenticator code required for re-authentication.',
        statusCode: 400,
      });
    }
    await verifyTotpForUser(db, userId, totpCode);
  }

  const policy = await getEffectiveSessionPolicy(db);
  const now = new Date(nowMs ?? Date.now());
  const criticalFreshUntil = new Date(now.getTime() + policy.criticalFreshAuthWindowMs);
  const routineFreshUntil = new Date(now.getTime() + policy.routineFreshAuthWindowMs);
  await db
    .update(sessions)
    .set({
      lockedAt: null,
      lastActiveAt: now,
      mfaVerifiedAt: user.twoFactorEnabled ? now : null,
      freshUntil: routineFreshUntil,
      updatedAt: now,
    })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));
  await db
    .update(users)
    .set({ lastReauthAt: now, lastActivityAt: now })
    .where(eq(users.id, userId));

  await recordAuditEvent(db, {
    actorId: userId,
    actorRole: await getPrimaryActorRole(db, userId),
    category: 'auth',
    action: 'auth.reauthenticated',
    outcome: 'success',
    entityType: 'session',
    entityId: sessionId,
    metadata: {
      routineWindowMinutes: policy.routineFreshAuthWindowMinutes,
      criticalWindowMinutes: policy.criticalFreshAuthWindowMinutes,
    },
  });

  return { freshUntil: criticalFreshUntil, routineFreshUntil, criticalFreshUntil };
}

export async function beginTotpEnrollment(
  db: AppDb,
  userId: string,
  email: string,
): Promise<{ secretBase32: string; otpauthUri: string }> {
  const secretBase32 = generateTotpSecret();
  const secretEncrypted = encryptSecret(secretBase32, getEncryptionKey());
  const id = `mfa_${crypto.randomUUID().replace(/-/g, '')}`;

  await db
    .insert(twoFactor)
    .values({
      id,
      userId,
      secretEncrypted,
      backupCodes: '[]',
      verified: false,
      failedVerificationCount: 0,
    })
    .onConflictDoUpdate({
      target: twoFactor.userId,
      set: {
        secretEncrypted,
        verified: false,
        failedVerificationCount: 0,
        lockedUntil: null,
        lastUsedTotpStep: null,
        updatedAt: new Date(),
      },
    });

  return {
    secretBase32,
    otpauthUri: buildTotpUri(secretBase32, email, 'AROVYANNT Admin'),
  };
}

export async function finalizeTotpEnrollment(
  db: AppDb,
  userId: string,
  sessionId: string,
  submittedCode: string,
): Promise<{ recoveryCodes: string[] }> {
  const [record] = await db.select().from(twoFactor).where(eq(twoFactor.userId, userId)).limit(1);
  if (!record) {
    throw new AppError({
      code: 'NOT_FOUND',
      message: 'MFA enrollment has not been started.',
      statusCode: 404,
    });
  }
  const secret = decryptSecret(record.secretEncrypted, getEncryptionKey());
  const check = verifyTotpCode(secret, submittedCode, { lastUsedStep: record.lastUsedTotpStep });
  if (!check.valid || check.matchedStep === null) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid authenticator code.',
      statusCode: 401,
    });
  }

  const recoveryCodes = generateRecoveryCodes(10);
  const encKey = getEncryptionKey();
  const now = new Date();

  const policy = await getEffectiveSessionPolicy(db);
  await db.transaction(async (tx) => {
    await tx
      .update(twoFactor)
      .set({
        verified: true,
        lastUsedTotpStep: check.matchedStep,
        failedVerificationCount: 0,
        lockedUntil: null,
        updatedAt: now,
      })
      .where(eq(twoFactor.userId, userId));

    await tx
      .update(users)
      .set({ twoFactorEnabled: true, updatedAt: now })
      .where(eq(users.id, userId));

    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx.insert(mfaRecoveryCodes).values(
      recoveryCodes.map((code) => ({
        id: `rc_${crypto.randomUUID().replace(/-/g, '')}`,
        userId,
        codeHash: hashRecoveryCode(code, encKey),
      })),
    );

    await tx
      .update(sessions)
      .set({
        mfaVerifiedAt: now,
        lockedAt: null,
        lastActiveAt: now,
        freshUntil: new Date(now.getTime() + policy.routineFreshAuthWindowMs),
        updatedAt: now,
      })
      .where(eq(sessions.id, sessionId));
  });

  await recordAuditEvent(db, {
    actorId: userId,
    actorRole: await getPrimaryActorRole(db, userId),
    category: 'security',
    action: 'mfa.enrolled',
    outcome: 'success',
    entityType: 'user',
    entityId: userId,
  });

  return { recoveryCodes };
}

export async function verifyTotpForUser(
  db: AppDb,
  userId: string,
  submittedCode: string,
  nowMs: number = Date.now(),
  context?: { policy?: EffectiveSessionPolicy; actorRole?: string },
): Promise<{ matchedStep: number }> {
  const [record] = await db.select().from(twoFactor).where(eq(twoFactor.userId, userId)).limit(1);
  if (!record || !record.verified) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'MFA is not configured for this account.',
      statusCode: 401,
    });
  }
  if (record.lockedUntil && record.lockedUntil.getTime() > nowMs) {
    throw new AppError({
      code: 'RATE_LIMITED',
      message: 'MFA temporarily locked after failed attempts.',
      statusCode: 429,
    });
  }

  const secret = decryptSecret(record.secretEncrypted, getEncryptionKey());
  const check = verifyTotpCode(secret, submittedCode, {
    nowMs,
    lastUsedStep: record.lastUsedTotpStep,
  });

  if (!check.valid || check.matchedStep === null) {
    const policy = context?.policy ?? (await getEffectiveSessionPolicy(db));
    const nextFailures = record.failedVerificationCount + 1;
    const lockedUntil =
      nextFailures >= policy.totpMaxFailedAttempts ? new Date(nowMs + policy.totpLockoutMs) : null;
    await db
      .update(twoFactor)
      .set({
        failedVerificationCount: nextFailures,
        lockedUntil,
        updatedAt: new Date(nowMs),
      })
      .where(eq(twoFactor.userId, userId));

    await recordAuditEvent(db, {
      actorId: userId,
      actorRole: context?.actorRole ?? (await getPrimaryActorRole(db, userId)),
      category: 'security',
      action: check.replayed ? 'mfa.totp_replay_blocked' : 'mfa.totp_failed',
      outcome: 'denied',
      entityType: 'user',
      entityId: userId,
      metadata: { locked: Boolean(lockedUntil) },
    });
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: check.replayed
        ? 'Code was already used. Wait for the next code.'
        : 'Invalid authenticator code.',
      statusCode: 401,
    });
  }

  await db
    .update(twoFactor)
    .set({
      lastUsedTotpStep: check.matchedStep,
      failedVerificationCount: 0,
      lockedUntil: null,
      updatedAt: new Date(nowMs),
    })
    .where(eq(twoFactor.userId, userId));

  return { matchedStep: check.matchedStep };
}

export async function completeMfaChallenge(
  db: AppDb,
  userId: string,
  sessionId: string,
  submittedCode: string,
  mode: 'totp' | 'recovery',
  context?: { policy?: EffectiveSessionPolicy; actorRole?: string },
): Promise<void> {
  const now = new Date();
  const policy = context?.policy ?? (await getEffectiveSessionPolicy(db));
  const actorRole = context?.actorRole ?? (await getPrimaryActorRole(db, userId));

  if (mode === 'totp') {
    await verifyTotpForUser(db, userId, submittedCode, now.getTime(), { policy, actorRole });
  } else {
    const codeHash = hashRecoveryCode(submittedCode, getEncryptionKey());
    // Atomic single-use redemption: succeeds only once when `used_at IS NULL`.
    const redeemed = await db
      .update(mfaRecoveryCodes)
      .set({ usedAt: now })
      .where(
        and(
          eq(mfaRecoveryCodes.userId, userId),
          eq(mfaRecoveryCodes.codeHash, codeHash),
          isNull(mfaRecoveryCodes.usedAt),
        ),
      )
      .returning({ id: mfaRecoveryCodes.id });

    if (redeemed.length === 0) {
      await recordAuditEvent(db, {
        actorId: userId,
        actorRole,
        category: 'security',
        action: 'mfa.recovery_code_failed',
        outcome: 'denied',
        entityType: 'user',
        entityId: userId,
      });
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Invalid or already-used recovery code.',
        statusCode: 401,
      });
    }
    await recordAuditEvent(db, {
      actorId: userId,
      actorRole,
      category: 'security',
      action: 'mfa.recovery_code_used',
      outcome: 'success',
      entityType: 'user',
      entityId: userId,
    });
  }

  await db
    .update(sessions)
    .set({
      mfaVerifiedAt: now,
      lockedAt: null,
      lastActiveAt: now,
      freshUntil: new Date(now.getTime() + policy.routineFreshAuthWindowMs),
      updatedAt: now,
    })
    .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)));

  await recordAuditEvent(db, {
    actorId: userId,
    actorRole,
    category: 'auth',
    action: 'mfa.challenge_passed',
    outcome: 'success',
    entityType: 'session',
    entityId: sessionId,
    metadata: { mode },
  });
}

export async function regenerateRecoveryCodes(
  db: AppDb,
  userId: string,
): Promise<{ recoveryCodes: string[] }> {
  const codes = generateRecoveryCodes(10);
  const encKey = getEncryptionKey();

  await db.transaction(async (tx) => {
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx.insert(mfaRecoveryCodes).values(
      codes.map((code) => ({
        id: `rc_${crypto.randomUUID().replace(/-/g, '')}`,
        userId,
        codeHash: hashRecoveryCode(code, encKey),
      })),
    );
  });

  await recordAuditEvent(db, {
    actorId: userId,
    actorRole: await getPrimaryActorRole(db, userId),
    category: 'security',
    action: 'mfa.recovery_codes_regenerated',
    outcome: 'success',
    entityType: 'user',
    entityId: userId,
  });

  return { recoveryCodes: codes };
}

export async function createInvitation(
  db: AppDb,
  actor: ActorContext,
  email: string,
  requestedRoleKey?: RoleKey,
  expiresInHours: number = SESSION_POLICY.invitationDefaultHours,
  options: { revokePreviousPending?: boolean; baseUrl?: string } = {},
): Promise<{
  id: string;
  rawToken: string;
  expiresAt: Date;
  roleKey: RoleKey;
  revokedPreviousCount: number;
  emailDelivery?: EmailSendResult;
}> {
  await requirePermission(db, actor, 'access:invitations:manage');

  const normalized = email.trim().toLowerCase();
  const [allow] = await db
    .select()
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, normalized))
    .limit(1);
  if (!allow || allow.status !== 'allowed') {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Email must be added to the server-side allowlist before inviting.',
      statusCode: 403,
    });
  }

  // Strictly derive invitation role from the authorized allowlist entry.
  const derivedRole = allow.roleKey as RoleKey;
  if (requestedRoleKey && requestedRoleKey !== derivedRole) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: `Invitation role must match the allowlisted role (${ROLE_LABELS[derivedRole] ?? derivedRole}).`,
      statusCode: 403,
    });
  }

  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);
  if (existingUser) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'An account is already registered for this email.',
      statusCode: 409,
    });
  }

  const rawToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(rawToken);
  const id = `inv_${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

  let revokedPreviousCount = 0;
  await db.transaction(async (tx) => {
    if (options.revokePreviousPending) {
      const revoked = await tx
        .update(invitations)
        .set({ status: 'revoked' })
        .where(and(eq(invitations.email, normalized), eq(invitations.status, 'pending')))
        .returning({ id: invitations.id });
      revokedPreviousCount = revoked.length;
    }

    await tx.insert(invitations).values({
      id,
      email: normalized,
      tokenHash,
      roleKey: derivedRole,
      status: 'pending',
      invitedByUserId: actor.userId,
      expiresAt,
    });
  });

  const emailContent = options.baseUrl
    ? buildInvitationEmailContent({
        baseUrl: options.baseUrl,
        rawToken,
        roleLabel: ROLE_LABELS[derivedRole] ?? derivedRole,
        expiresAt,
      })
    : undefined;

  const notifResult = await enqueueNotification(db, {
    dedupKey: `invite:${id}`,
    templateKey: 'auth.invitation_issued',
    severity: 'info',
    title: 'AROVYANNT Admin Invitation',
    body: `An expiring single-use admin invitation (${ROLE_LABELS[derivedRole] ?? derivedRole}) was issued for ${normalized}.`,
    // Raw token URL is sent strictly to the outgoing email transport — never persisted in DB outbox.
    emailText: emailContent?.text,
    emailHtml: emailContent?.html,
    actorId: actor.userId,
    resourceType: 'invitation',
    resourceId: id,
    channels: ['email'],
    recipients: [{ email: normalized }],
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: options.revokePreviousPending ? 'invitation.reissued' : 'invitation.created',
    outcome: 'success',
    entityType: 'invitation',
    entityId: id,
    correlationId: actor.correlationId,
    after: {
      email: normalized,
      roleKey: derivedRole,
      expiresAt: expiresAt.toISOString(),
      revokedPreviousCount,
    },
  });

  return {
    id,
    rawToken,
    expiresAt,
    roleKey: derivedRole,
    revokedPreviousCount,
    ...(notifResult.emailResult ? { emailDelivery: notifResult.emailResult } : {}),
  };
}

export async function revokeInvitation(
  db: AppDb,
  actor: ActorContext,
  invitationId: string,
  confirmationPhrase: string,
): Promise<{ email: string }> {
  await requirePermission(db, actor, 'access:invitations:manage');
  assertCriticalConfirmation(confirmationPhrase);

  const updated = await db
    .update(invitations)
    .set({ status: 'revoked' })
    .where(and(eq(invitations.id, invitationId), eq(invitations.status, 'pending')))
    .returning({ id: invitations.id, email: invitations.email });

  if (updated.length === 0) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Only pending invitations can be revoked.',
      statusCode: 409,
    });
  }

  const email = updated[0]?.email ?? '';
  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: 'invitation.revoked',
    outcome: 'success',
    entityType: 'invitation',
    entityId: invitationId,
    correlationId: actor.correlationId,
    after: { status: 'revoked', email },
  });

  return { email };
}

export async function acceptInvitation(
  db: AppDb,
  rawToken: string,
  name: string,
  password: string,
): Promise<{ userId: string; email: string }> {
  const tokenHash = sha256Hex(rawToken);
  const now = new Date();

  return db.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(invitations)
      .where(eq(invitations.tokenHash, tokenHash))
      .limit(1);
    if (!inv) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired invitation token.',
        statusCode: 401,
      });
    }
    if (inv.status !== 'pending') {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Invitation has already been used or revoked.',
        statusCode: 409,
      });
    }
    if (inv.expiresAt.getTime() <= now.getTime()) {
      await tx.update(invitations).set({ status: 'expired' }).where(eq(invitations.id, inv.id));
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Invitation token has expired.',
        statusCode: 401,
      });
    }

    const [allow] = await tx
      .select()
      .from(emailAllowlist)
      .where(eq(emailAllowlist.email, inv.email))
      .limit(1);
    if (!allow || allow.status !== 'allowed') {
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'This email is no longer authorized.',
        statusCode: 403,
      });
    }

    // Refuse role substitution or stale invitations whose role no longer matches the allowlist.
    if (inv.roleKey !== allow.roleKey) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Invitation role no longer matches the allowlist entry. Request a new invitation.',
        statusCode: 409,
      });
    }

    // Atomic compare-and-swap prevents concurrent double-redemption.
    const claimed = await tx
      .update(invitations)
      .set({ status: 'accepted', acceptedAt: now })
      .where(and(eq(invitations.id, inv.id), eq(invitations.status, 'pending')))
      .returning({ id: invitations.id });
    if (claimed.length === 0) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Invitation has already been used or revoked.',
        statusCode: 409,
      });
    }

    const [existingUser] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, inv.email))
      .limit(1);
    if (existingUser) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'An account already exists for this email.',
        statusCode: 409,
      });
    }

    const userId = `usr_${crypto.randomUUID().replace(/-/g, '')}`;
    const passwordHash = await hashPassword(password);
    const assignedRole = allow.roleKey as RoleKey;

    await tx.insert(users).values({
      id: userId,
      name: name.trim(),
      email: inv.email,
      emailVerified: true, // Invitation redemption verifies ownership of invited address
      status: 'active',
      twoFactorEnabled: false,
    });

    await tx.insert(accounts).values({
      id: `acc_${crypto.randomUUID().replace(/-/g, '')}`,
      accountId: userId,
      providerId: 'credential',
      userId,
      password: passwordHash,
    });

    await tx.insert(userRoles).values({
      userId,
      roleKey: assignedRole,
      grantedByUserId: inv.invitedByUserId,
    });

    await tx
      .update(invitations)
      .set({ acceptedByUserId: userId })
      .where(eq(invitations.id, inv.id));

    await recordAuditEvent(tx as unknown as AppDb, {
      actorId: userId,
      actorRole: assignedRole,
      category: 'auth',
      action: 'invitation.accepted',
      outcome: 'success',
      entityType: 'user',
      entityId: userId,
      after: { email: inv.email, roleKey: assignedRole },
    });

    return { userId, email: inv.email };
  });
}

export async function createPasswordResetToken(
  db: AppDb,
  email: string,
  options: { baseUrl?: string } = {},
): Promise<{ issued: boolean; rawToken?: string }> {
  const normalized = email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
  if (!user || user.status !== 'active') {
    // Always appear uniform to caller to resist account enumeration.
    return { issued: false };
  }

  const [allow] = await db
    .select({ status: emailAllowlist.status })
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, normalized))
    .limit(1);
  if (!allow || allow.status !== 'allowed') {
    return { issued: false };
  }

  const rawToken = generateOpaqueToken(32);
  const id = `pw_${crypto.randomUUID().replace(/-/g, '')}`;
  const expiresAt = new Date(Date.now() + SESSION_POLICY.passwordResetTokenMs);
  await db.insert(verifications).values({
    id,
    identifier: `password-reset:${user.id}`,
    value: sha256Hex(rawToken),
    expiresAt,
  });

  const emailContent = options.baseUrl
    ? buildPasswordResetEmailContent({ baseUrl: options.baseUrl, rawToken, expiresAt })
    : undefined;

  await enqueueNotification(db, {
    dedupKey: `pw-reset:${id}`,
    templateKey: 'auth.password_reset',
    severity: 'warning',
    title: 'Password reset requested',
    body: 'A single-use 30-minute password reset link was requested for your AROVYANNT admin account.',
    emailText: emailContent?.text,
    emailHtml: emailContent?.html,
    resourceType: 'user',
    resourceId: user.id,
    channels: ['email'],
    recipients: [{ userId: user.id, email: normalized }],
  });

  return { issued: true, rawToken };
}

export async function completePasswordReset(
  db: AppDb,
  rawToken: string,
  newPassword: string,
): Promise<{ userId: string }> {
  const hash = sha256Hex(rawToken);
  const now = new Date();

  const [ver] = await db.select().from(verifications).where(eq(verifications.value, hash)).limit(1);
  if (
    !ver ||
    !ver.identifier.startsWith('password-reset:') ||
    ver.expiresAt.getTime() <= now.getTime()
  ) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired reset token.',
      statusCode: 401,
    });
  }
  const userId = ver.identifier.slice('password-reset:'.length);
  const [user] = await db
    .select({ id: users.id, email: users.email, status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || user.status !== 'active') {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Invalid or expired reset token.',
      statusCode: 401,
    });
  }

  const passwordHash = await hashPassword(newPassword);

  await db.transaction(async (tx) => {
    // Atomic single-use token consumption prevents concurrent replay.
    const consumed = await tx
      .delete(verifications)
      .where(and(eq(verifications.id, ver.id), eq(verifications.value, hash)))
      .returning({ id: verifications.id });
    if (consumed.length === 0) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Invalid or expired reset token.',
        statusCode: 401,
      });
    }

    await tx
      .update(accounts)
      .set({ password: passwordHash, updatedAt: now })
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')));
    // Revoke all existing sessions; MFA enrollment (`twoFactorEnabled`) is never cleared.
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  });

  await recordAuditEvent(db, {
    actorId: userId,
    actorRole: await getPrimaryActorRole(db, userId),
    category: 'security',
    action: 'auth.password_reset_completed',
    outcome: 'success',
    entityType: 'user',
    entityId: userId,
  });

  return { userId };
}

export async function listSessionsForUser(db: AppDb, userId: string) {
  return db
    .select({
      id: sessions.id,
      ipAddress: sessions.ipAddress,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      lastActiveAt: sessions.lastActiveAt,
      expiresAt: sessions.expiresAt,
      lockedAt: sessions.lockedAt,
      mfaVerifiedAt: sessions.mfaVerifiedAt,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.lastActiveAt));
}

export async function revokeSessionById(
  db: AppDb,
  userId: string,
  targetSessionId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(sessions)
    .where(and(eq(sessions.id, targetSessionId), eq(sessions.userId, userId)))
    .returning({ id: sessions.id });
  if (deleted.length > 0) {
    await recordAuditEvent(db, {
      actorId: userId,
      actorRole: await getPrimaryActorRole(db, userId),
      category: 'auth',
      action: 'session.revoked',
      outcome: 'success',
      entityType: 'session',
      entityId: targetSessionId,
    });
    return true;
  }
  return false;
}

export async function revokeOtherSessions(
  db: AppDb,
  userId: string,
  keepSessionId: string,
): Promise<number> {
  const deleted = await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)))
    .returning({ id: sessions.id });
  if (deleted.length > 0) {
    await recordAuditEvent(db, {
      actorId: userId,
      actorRole: await getPrimaryActorRole(db, userId),
      category: 'auth',
      action: 'session.revoked_others',
      outcome: 'success',
      entityType: 'user',
      entityId: userId,
      metadata: { revokedCount: deleted.length },
    });
  }
  return deleted.length;
}
