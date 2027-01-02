import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import {
  CRITICAL_CONFIRMATION_PHRASE,
  GOVERNANCE_VOTER_ROLE,
  type PermissionKey,
  type RoleKey,
} from '@arovyannt/contracts';
import {
  appSettings,
  approvalRequests,
  emailAllowlist,
  invitations,
  rolePermissions,
  sessions,
  userPermissions,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { recordAuditEvent } from './audit';

export interface ActorContext {
  userId: string;
  email: string;
  role: string;
  correlationId?: string;
}

/**
 * Computes effective permissions: role permissions + explicit user grants − explicit user denies.
 * Explicit `deny` ALWAYS overrides any role or grant permission (default-deny model).
 */
export async function getEffectivePermissions(
  db: AppDb,
  userId: string,
  preloadedRoleKeys?: string[],
): Promise<Set<PermissionKey>> {
  const effective = new Set<PermissionKey>();

  const roleKeys = preloadedRoleKeys ?? (await getUserRoles(db, userId));

  // Run sequentially to remain compatible with single-client `db.transaction` (`tx`)
  // and avoid `pg@9` concurrent-query deprecation warnings.
  const rolePerms =
    roleKeys.length > 0
      ? await db
          .select({ permissionKey: rolePermissions.permissionKey })
          .from(rolePermissions)
          .where(inArray(rolePermissions.roleKey, roleKeys))
      : [];
  const overrides = await db
    .select({
      permissionKey: userPermissions.permissionKey,
      effect: userPermissions.effect,
    })
    .from(userPermissions)
    .where(eq(userPermissions.userId, userId));

  for (const p of rolePerms) {
    effective.add(p.permissionKey as PermissionKey);
  }
  for (const ov of overrides) {
    if (ov.effect === 'grant') {
      effective.add(ov.permissionKey as PermissionKey);
    }
  }
  for (const ov of overrides) {
    if (ov.effect === 'deny') {
      effective.delete(ov.permissionKey as PermissionKey);
    }
  }

  return effective;
}

export async function getUserRoles(db: AppDb, userId: string): Promise<string[]> {
  const rows = await db
    .select({ roleKey: userRoles.roleKey })
    .from(userRoles)
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.roleKey);
}

export async function hasPermission(
  db: AppDb,
  userId: string,
  permissionKey: PermissionKey,
): Promise<boolean> {
  const [user] = await db
    .select({ status: users.status, email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || user.status !== 'active') return false;

  const [allow] = await db
    .select({ status: emailAllowlist.status })
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, user.email.toLowerCase()))
    .limit(1);
  if (!allow || allow.status !== 'allowed') return false;

  const perms = await getEffectivePermissions(db, userId);
  return perms.has(permissionKey);
}

export async function requirePermission(
  db: AppDb,
  actor: ActorContext,
  permissionKey: PermissionKey,
): Promise<void> {
  const allowed = await hasPermission(db, actor.userId, permissionKey);
  if (!allowed) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'security',
      action: 'rbac.permission_denied',
      outcome: 'denied',
      entityType: 'permission',
      entityId: permissionKey,
      correlationId: actor.correlationId,
    });
    throw new AppError({
      code: 'FORBIDDEN',
      message: `Missing required permission: ${permissionKey}`,
      statusCode: 403,
    });
  }
}

export function assertCriticalConfirmation(phrase: string): void {
  if (phrase.trim() !== CRITICAL_CONFIRMATION_PHRASE) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to confirm this critical action.`,
      statusCode: 400,
    });
  }
}

const PROTECTED_VOTER_PERMISSIONS: ReadonlySet<PermissionKey> = new Set([
  'governance:requests:review',
  'governance:requests:execute',
]);

async function isFormalGovernanceMode(db: AppDb): Promise<boolean> {
  const [row] = await db
    .select({ valueJson: appSettings.valueJson })
    .from(appSettings)
    .where(eq(appSettings.key, 'governance.operating_mode'))
    .limit(1);
  return row?.valueJson?.mode === 'formal_director_governance';
}

async function countActiveSuperAdmins(db: AppDb, excludeUserId?: string): Promise<number> {
  const saRows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .where(eq(userRoles.roleKey, 'super_administrator'));
  const saIds = new Set(saRows.map((r) => r.userId));
  if (saIds.size === 0) return 0;

  const allowRows = await db
    .select({ email: emailAllowlist.email })
    .from(emailAllowlist)
    .where(eq(emailAllowlist.status, 'allowed'));
  const allowed = new Set(allowRows.map((a) => a.email.toLowerCase()));

  const activeUsers = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.status, 'active'));

  return activeUsers.filter(
    (u) => u.id !== excludeUserId && saIds.has(u.id) && allowed.has(u.email.toLowerCase()),
  ).length;
}

async function countOpenGovernanceRequests(db: AppDb): Promise<number> {
  const rows = await db
    .select({ id: approvalRequests.id })
    .from(approvalRequests)
    .where(inArray(approvalRequests.status, ['pending', 'changes_requested', 'approved']));
  return rows.length;
}

export async function setUserPermissionOverride(
  db: AppDb,
  actor: ActorContext,
  targetUserId: string,
  permissionKey: PermissionKey,
  effect: 'grant' | 'deny' | 'clear',
  reason: string,
  confirmationPhrase: string,
): Promise<void> {
  await requirePermission(db, actor, 'access:roles:manage');
  assertCriticalConfirmation(confirmationPhrase);

  const [target] = await db
    .select({ id: users.id, email: users.email, status: users.status })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!target) {
    throw new AppError({ code: 'NOT_FOUND', message: 'User account not found.', statusCode: 404 });
  }

  // Prevent unilateral self-escalation on restricted privileges.
  if (targetUserId === actor.userId && effect === 'grant') {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Users cannot grant privileges to themselves.',
      statusCode: 403,
    });
  }

  const targetRoles = await getUserRoles(db, targetUserId);

  // Director quorum voting/execution rights cannot be granted via overrides to non-directors.
  if (effect === 'grant' && PROTECTED_VOTER_PERMISSIONS.has(permissionKey)) {
    if (!targetRoles.includes(GOVERNANCE_VOTER_ROLE)) {
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'Governance voting and execution permissions are restricted to the Director role.',
        statusCode: 403,
      });
    }
  }

  // Urgent publication privilege grants/revokes for non-directors (e.g. Content Managers) ALWAYS
  // require approved critical governance execution — even during initial_delivery mode.
  if (permissionKey === 'content:publish_urgent' && !targetRoles.includes(GOVERNANCE_VOTER_ROLE)) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'security',
      action: 'rbac.permission_override_blocked_governance_required',
      outcome: 'denied',
      entityType: 'user',
      entityId: targetUserId,
      correlationId: actor.correlationId,
      after: { permissionKey, effect, reason },
    });
    throw new AppError({
      code: 'APPROVAL_REQUIRED',
      message:
        'Granting or revoking urgent publication privileges for non-director accounts requires an approved critical_access_change governance request.',
      statusCode: 403,
    });
  }

  // Prevent removing administrative recovery capability from the last active Super Administrator.
  if (
    effect === 'deny' &&
    permissionKey === 'access:roles:manage' &&
    targetRoles.includes('super_administrator') &&
    (await countActiveSuperAdmins(db, targetUserId)) === 0
  ) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Cannot remove role management from the last active Super Administrator.',
      statusCode: 409,
    });
  }

  const [previous] = await db
    .select()
    .from(userPermissions)
    .where(
      and(
        eq(userPermissions.userId, targetUserId),
        eq(userPermissions.permissionKey, permissionKey),
      ),
    )
    .limit(1);

  await db.transaction(async (tx) => {
    if (effect === 'clear') {
      await tx
        .delete(userPermissions)
        .where(
          and(
            eq(userPermissions.userId, targetUserId),
            eq(userPermissions.permissionKey, permissionKey),
          ),
        );
    } else {
      await tx
        .insert(userPermissions)
        .values({
          userId: targetUserId,
          permissionKey,
          effect,
          grantedByUserId: actor.userId,
          reason,
        })
        .onConflictDoUpdate({
          target: [userPermissions.userId, userPermissions.permissionKey],
          set: { effect, grantedByUserId: actor.userId, reason, createdAt: new Date() },
        });
    }

    // Revoke target sessions on privilege reduction (skip actor's own session).
    if (effect === 'deny' && targetUserId !== actor.userId) {
      await tx.delete(sessions).where(eq(sessions.userId, targetUserId));
    }
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: `rbac.permission_${effect}`,
    outcome: 'success',
    entityType: 'user',
    entityId: targetUserId,
    correlationId: actor.correlationId,
    before: previous
      ? { permissionKey, effect: previous.effect }
      : { permissionKey, effect: 'none' },
    after: { permissionKey, effect, reason },
  });
}

export async function reassignUserRole(
  db: AppDb,
  actor: ActorContext,
  targetUserId: string,
  nextRoleKey: RoleKey,
  reason: string,
  confirmationPhrase: string,
): Promise<{ previousRoles: string[]; nextRole: RoleKey }> {
  await requirePermission(db, actor, 'access:roles:manage');
  assertCriticalConfirmation(confirmationPhrase);

  if (targetUserId === actor.userId) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'You cannot reassign your own role.',
      statusCode: 403,
    });
  }

  const [target] = await db
    .select({ id: users.id, email: users.email, status: users.status })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!target) {
    throw new AppError({ code: 'NOT_FOUND', message: 'User account not found.', statusCode: 404 });
  }

  const previousRoles = await getUserRoles(db, targetUserId);
  if (previousRoles.length === 1 && previousRoles[0] === nextRoleKey) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'User already holds the selected role.',
      statusCode: 409,
    });
  }

  const touchesDirector =
    previousRoles.includes(GOVERNANCE_VOTER_ROLE) || nextRoleKey === GOVERNANCE_VOTER_ROLE;
  const touchesSuperAdmin =
    previousRoles.includes('super_administrator') || nextRoleKey === 'super_administrator';

  // Guard last active Super Administrator recovery capability.
  if (
    previousRoles.includes('super_administrator') &&
    nextRoleKey !== 'super_administrator' &&
    (await countActiveSuperAdmins(db, targetUserId)) === 0
  ) {
    throw new AppError({
      code: 'CONFLICT',
      message: 'Cannot reassign the last active Super Administrator.',
      statusCode: 409,
    });
  }

  // Prevent unilateral promotion of any existing user to Director in ALL modes
  // (including initial_delivery). Requires an approved critical_access_change governance request.
  if (nextRoleKey === GOVERNANCE_VOTER_ROLE) {
    await recordAuditEvent(db, {
      actorId: actor.userId,
      actorRole: actor.role,
      category: 'security',
      action: 'user.role_reassignment_blocked_governance_required',
      outcome: 'denied',
      entityType: 'user',
      entityId: targetUserId,
      correlationId: actor.correlationId,
      before: { roles: previousRoles },
      after: { nextRole: nextRoleKey, reason },
    });
    throw new AppError({
      code: 'APPROVAL_REQUIRED',
      message:
        'Promoting an existing user to Director requires an approved critical_access_change governance request.',
      statusCode: 403,
    });
  }

  // Prevent unilateral demotion/reassignment of governance roles in formal mode.
  if ((touchesDirector || touchesSuperAdmin) && (await isFormalGovernanceMode(db))) {
    throw new AppError({
      code: 'FORBIDDEN',
      message:
        'Reassigning Director or Super Administrator roles requires a peer-approved critical access change request in formal governance mode.',
      statusCode: 403,
    });
  }

  // Prevent manipulating the eligible director population while open governance requests exist.
  if (touchesDirector && (await countOpenGovernanceRequests(db)) > 0) {
    throw new AppError({
      code: 'CONFLICT',
      message:
        'Cannot change Director membership while open governance requests exist. Resolve or cancel open requests first.',
      statusCode: 409,
    });
  }

  const normalizedEmail = target.email.toLowerCase();
  await db.transaction(async (tx) => {
    await tx.delete(userRoles).where(eq(userRoles.userId, targetUserId));
    await tx.insert(userRoles).values({
      userId: targetUserId,
      roleKey: nextRoleKey,
      grantedByUserId: actor.userId,
    });
    await tx
      .update(emailAllowlist)
      .set({ roleKey: nextRoleKey, updatedAt: new Date() })
      .where(eq(emailAllowlist.email, normalizedEmail));
    await tx
      .update(invitations)
      .set({ status: 'revoked' })
      .where(and(eq(invitations.email, normalizedEmail), eq(invitations.status, 'pending')));
    // Immediately invalidate sessions so updated role permissions take effect cleanly.
    await tx.delete(sessions).where(eq(sessions.userId, targetUserId));
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: 'user.role_reassigned',
    outcome: 'success',
    entityType: 'user',
    entityId: targetUserId,
    correlationId: actor.correlationId,
    before: { roles: previousRoles, email: normalizedEmail },
    after: { roleKey: nextRoleKey, reason },
  });

  return { previousRoles, nextRole: nextRoleKey };
}

export async function setUserAccountStatus(
  db: AppDb,
  actor: ActorContext,
  targetUserId: string,
  status: 'active' | 'suspended',
  reason: string,
  confirmationPhrase: string,
): Promise<void> {
  await requirePermission(db, actor, 'access:users:suspend');
  assertCriticalConfirmation(confirmationPhrase);

  if (targetUserId === actor.userId && status === 'suspended') {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'You cannot suspend your own active account.',
      statusCode: 403,
    });
  }

  const [target] = await db
    .select({ id: users.id, status: users.status, email: users.email })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);
  if (!target) {
    throw new AppError({ code: 'NOT_FOUND', message: 'User account not found.', statusCode: 404 });
  }

  if (status === 'suspended') {
    const targetRoles = await getUserRoles(db, targetUserId);
    if (
      targetRoles.includes('super_administrator') &&
      (await countActiveSuperAdmins(db, targetUserId)) === 0
    ) {
      throw new AppError({
        code: 'CONFLICT',
        message: 'Cannot suspend the last active Super Administrator.',
        statusCode: 409,
      });
    }
    if (
      targetRoles.includes(GOVERNANCE_VOTER_ROLE) &&
      (await countOpenGovernanceRequests(db)) > 0
    ) {
      throw new AppError({
        code: 'CONFLICT',
        message:
          'Cannot suspend an active Director while open governance requests exist. Resolve or cancel open requests first.',
        statusCode: 409,
      });
    }
  }

  await db.transaction(async (tx) => {
    await tx.update(users).set({ status, updatedAt: new Date() }).where(eq(users.id, targetUserId));

    if (status === 'suspended') {
      // Immediately revoke all active sessions on suspension.
      await tx.delete(sessions).where(eq(sessions.userId, targetUserId));
    }
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: status === 'suspended' ? 'user.suspended' : 'user.reactivated',
    outcome: 'success',
    entityType: 'user',
    entityId: targetUserId,
    correlationId: actor.correlationId,
    before: { status: target.status },
    after: { status, reason },
  });
}

export async function upsertAllowlistEntry(
  db: AppDb,
  actor: ActorContext,
  email: string,
  roleKey: RoleKey,
  status: 'allowed' | 'revoked',
  note: string,
  confirmationPhrase: string,
): Promise<{ id: string }> {
  await requirePermission(db, actor, 'access:allowlist:manage');
  assertCriticalConfirmation(confirmationPhrase);

  const normalized = email.trim().toLowerCase();
  const [existing] = await db
    .select()
    .from(emailAllowlist)
    .where(eq(emailAllowlist.email, normalized))
    .limit(1);

  if (existing && status === 'revoked' && normalized === actor.email.toLowerCase()) {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'You cannot revoke your own email from the allowlist.',
      statusCode: 403,
    });
  }

  const [linkedUser] = await db
    .select({ id: users.id, status: users.status })
    .from(users)
    .where(eq(users.email, normalized))
    .limit(1);

  if (linkedUser) {
    const targetRoles = await getUserRoles(db, linkedUser.id);
    if (status === 'revoked') {
      if (
        targetRoles.includes('super_administrator') &&
        (await countActiveSuperAdmins(db, linkedUser.id)) === 0
      ) {
        throw new AppError({
          code: 'CONFLICT',
          message: 'Cannot revoke allowlist access for the last active Super Administrator.',
          statusCode: 409,
        });
      }
      if (
        targetRoles.includes(GOVERNANCE_VOTER_ROLE) &&
        (await countOpenGovernanceRequests(db)) > 0
      ) {
        throw new AppError({
          code: 'CONFLICT',
          message:
            'Cannot revoke allowlist access for an active Director while open governance requests exist.',
          statusCode: 409,
        });
      }
    } else if (existing && existing.roleKey !== roleKey) {
      throw new AppError({
        code: 'CONFLICT',
        message:
          'This email belongs to a registered account. Use Role Reassignment to change its role cleanly.',
        statusCode: 409,
      });
    }
  } else if (
    status === 'allowed' &&
    (roleKey === GOVERNANCE_VOTER_ROLE || roleKey === 'super_administrator') &&
    (await isFormalGovernanceMode(db)) &&
    !existing
  ) {
    throw new AppError({
      code: 'FORBIDDEN',
      message:
        'Allowlisting new Director or Super Administrator accounts requires a peer-approved critical access change request in formal governance mode.',
      statusCode: 403,
    });
  }

  const id = existing?.id ?? `allow_${crypto.randomUUID().replace(/-/g, '')}`;
  await db.transaction(async (tx) => {
    await tx
      .insert(emailAllowlist)
      .values({
        id,
        email: normalized,
        roleKey: linkedUser && existing ? existing.roleKey : roleKey,
        status,
        note,
        addedByUserId: actor.userId,
      })
      .onConflictDoUpdate({
        target: emailAllowlist.email,
        set: {
          roleKey: linkedUser && existing ? existing.roleKey : roleKey,
          status,
          note,
          updatedAt: new Date(),
        },
      });

    // Keep pending invitations synchronized with allowlist state.
    if (status === 'revoked' || (existing && existing.roleKey !== roleKey)) {
      await tx
        .update(invitations)
        .set({ status: 'revoked' })
        .where(and(eq(invitations.email, normalized), eq(invitations.status, 'pending')));
    }

    if (status === 'revoked' && linkedUser) {
      await tx.delete(sessions).where(eq(sessions.userId, linkedUser.id));
    }
  });

  await recordAuditEvent(db, {
    actorId: actor.userId,
    actorRole: actor.role,
    category: 'security',
    action: status === 'allowed' ? 'allowlist.allowed' : 'allowlist.revoked',
    outcome: 'success',
    entityType: 'email_allowlist',
    entityId: id,
    correlationId: actor.correlationId,
    before: existing
      ? { email: normalized, status: existing.status, roleKey: existing.roleKey }
      : undefined,
    after: { email: normalized, status, roleKey, note },
  });

  return { id };
}
