import { desc, eq } from 'drizzle-orm';
import { type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  createInvitation,
  reassignUserRole,
  revokeInvitation,
  setUserAccountStatus,
  setUserPermissionOverride,
  upsertAllowlistEntry,
} from '@arovyannt/auth';
import {
  AllowlistEntryInputSchema,
  CRITICAL_CONFIRMATION_PHRASE,
  CreateInvitationInputSchema,
  PermissionKeySchema,
  RoleKeySchema,
} from '@arovyannt/contracts';
import {
  emailAllowlist,
  getAdminRuntimeEnv,
  invitations,
  permissions,
  roles,
  userPermissions,
  userRoles,
  users,
} from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, assertGuardAccess, requireApiAuth } from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

const AccessMutationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add_allowlist'),
    email: AllowlistEntryInputSchema.shape.email,
    roleKey: RoleKeySchema,
    note: z.string().trim().max(240).default(''),
    confirmationPhrase: z.string(),
    reason: z.string().trim().min(5).max(500),
  }),
  z.object({
    action: z.literal('revoke_allowlist'),
    email: AllowlistEntryInputSchema.shape.email,
    roleKey: RoleKeySchema,
    note: z.string().trim().max(240).default(''),
    confirmationPhrase: z.string(),
    reason: z.string().trim().min(5).max(500),
  }),
  z.object({
    action: z.literal('create_invite'),
    email: CreateInvitationInputSchema.shape.email,
    roleKey: RoleKeySchema.optional(),
    expiresInHours: CreateInvitationInputSchema.shape.expiresInHours,
  }),
  z.object({
    action: z.literal('reissue_invite'),
    email: CreateInvitationInputSchema.shape.email,
    expiresInHours: CreateInvitationInputSchema.shape.expiresInHours,
  }),
  z.object({
    action: z.literal('revoke_invite'),
    invitationId: z.string().min(1).max(128),
    confirmationPhrase: z.string().refine((v) => v.trim() === CRITICAL_CONFIRMATION_PHRASE, {
      message: `Type "${CRITICAL_CONFIRMATION_PHRASE}" to revoke an invitation.`,
    }),
  }),
  z.object({
    action: z.literal('set_status'),
    targetUserId: z.string().min(1).max(128),
    status: z.enum(['active', 'suspended']),
    reason: z.string().trim().min(5).max(500),
    confirmationPhrase: z.string(),
  }),
  z.object({
    action: z.literal('reassign_role'),
    targetUserId: z.string().min(1).max(128),
    roleKey: RoleKeySchema,
    reason: z.string().trim().min(5).max(500),
    confirmationPhrase: z.string(),
  }),
  z.object({
    action: z.literal('set_permission_override'),
    targetUserId: z.string().min(1).max(128),
    permissionKey: PermissionKeySchema,
    effect: z.enum(['grant', 'deny', 'clear']),
    reason: z.string().trim().min(5).max(500),
    confirmationPhrase: z.string(),
  }),
]);

export async function GET(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req, {
      permission: 'access:users:read',
    });

    const perms = guard.permissions ?? new Set();
    const canReadAllowlist = perms.has('access:allowlist:read');
    const canManageAllowlist = perms.has('access:allowlist:manage');
    const canReadInvitations = perms.has('access:invitations:read');
    const canManageInvitations = perms.has('access:invitations:manage');
    const canSuspendUsers = perms.has('access:users:suspend');
    const canManageRoles = perms.has('access:roles:manage');
    const runtime = getAdminRuntimeEnv();

    const [allowRows, inviteRows, userRows, roleRows, permRows, userRoleRows, overrideRows] =
      await Promise.all([
        canReadAllowlist || canManageAllowlist || canManageInvitations
          ? db.select().from(emailAllowlist).orderBy(desc(emailAllowlist.createdAt))
          : Promise.resolve([]),
        canReadInvitations || canManageInvitations
          ? db
              .select({
                id: invitations.id,
                email: invitations.email,
                roleKey: invitations.roleKey,
                status: invitations.status,
                invitedByUserId: invitations.invitedByUserId,
                expiresAt: invitations.expiresAt,
                acceptedAt: invitations.acceptedAt,
                createdAt: invitations.createdAt,
              })
              .from(invitations)
              .orderBy(desc(invitations.createdAt))
          : Promise.resolve([]),
        db
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            emailVerified: users.emailVerified,
            status: users.status,
            twoFactorEnabled: users.twoFactorEnabled,
            lastActivityAt: users.lastActivityAt,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(desc(users.createdAt)),
        canManageRoles ? db.select().from(roles) : Promise.resolve([]),
        canManageRoles ? db.select().from(permissions) : Promise.resolve([]),
        db.select().from(userRoles),
        canManageRoles ? db.select().from(userPermissions) : Promise.resolve([]),
      ]);

    const allowByEmail = new Map(allowRows.map((a) => [a.email.toLowerCase(), a.status]));
    const enrichedUsers = userRows.map((u) => {
      const allowStatus = allowByEmail.get(u.email.toLowerCase()) ?? 'unknown';
      const readinessStatus =
        u.status === 'suspended'
          ? 'suspended'
          : allowStatus === 'revoked'
            ? 'allowlist_revoked'
            : u.twoFactorEnabled
              ? 'active_ready'
              : 'pending_mfa';
      return {
        ...u,
        allowlistStatus: allowStatus,
        readinessStatus,
        roles: userRoleRows.filter((ur) => ur.userId === u.id).map((ur) => ur.roleKey),
        overrides: overrideRows
          .filter((ov) => ov.userId === u.id)
          .map((ov) => ({
            permissionKey: ov.permissionKey,
            effect: ov.effect,
            reason: ov.reason,
          })),
      };
    });

    return apiOk({
      currentUserId: actor.userId,
      isFresh: Boolean(guard.isCriticalFresh),
      isRoutineFresh: Boolean(guard.isRoutineFresh),
      isCriticalFresh: Boolean(guard.isCriticalFresh),
      freshAuthPolicy: {
        routineMinutes: guard.policy?.routineFreshAuthWindowMinutes ?? 40,
        criticalMinutes: guard.policy?.criticalFreshAuthWindowMinutes ?? 5,
      },
      isProduction: runtime.appEnv === 'production',
      capabilities: {
        canReadAllowlist,
        canManageAllowlist,
        canReadInvitations,
        canManageInvitations,
        canSuspendUsers,
        canManageRoles,
      },
      allowlist: allowRows,
      invitations: inviteRows,
      users: enrichedUsers,
      roles: roleRows,
      permissions: permRows,
    });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { db, actor, guard } = await requireApiAuth(req);
    const parsed = AccessMutationSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid access mutation payload.',
        statusCode: 400,
      });
    }

    const input = parsed.data;
    const runtime = getAdminRuntimeEnv();

    if (input.action === 'add_allowlist' || input.action === 'revoke_allowlist') {
      const normalizedEmail = input.email.trim().toLowerCase();
      const [existingAllow] = await db
        .select({ roleKey: emailAllowlist.roleKey })
        .from(emailAllowlist)
        .where(eq(emailAllowlist.email, normalizedEmail))
        .limit(1);
      const touchesPrivilegedRole =
        input.roleKey === 'director' ||
        input.roleKey === 'super_administrator' ||
        existingAllow?.roleKey === 'director' ||
        existingAllow?.roleKey === 'super_administrator';
      await assertGuardAccess(db, guard, actor, {
        permission: 'access:allowlist:manage',
        operationKey: touchesPrivilegedRole
          ? 'access.allowlist.director'
          : input.action === 'add_allowlist'
            ? 'access.allowlist.add_non_director'
            : 'access.allowlist.revoke_non_director',
      });
      const res = await upsertAllowlistEntry(
        db,
        actor,
        input.email,
        input.roleKey,
        input.action === 'add_allowlist' ? 'allowed' : 'revoked',
        input.note || input.reason,
        input.confirmationPhrase,
      );
      return apiOk({ id: res.id, action: input.action });
    }

    if (input.action === 'create_invite' || input.action === 'reissue_invite') {
      const normalizedEmail = input.email.trim().toLowerCase();
      const [allowRow] = await db
        .select({ roleKey: emailAllowlist.roleKey })
        .from(emailAllowlist)
        .where(eq(emailAllowlist.email, normalizedEmail))
        .limit(1);
      const requestedRole = input.action === 'create_invite' ? input.roleKey : undefined;
      const isPrivilegedInvite =
        allowRow?.roleKey === 'director' ||
        allowRow?.roleKey === 'super_administrator' ||
        requestedRole === 'director' ||
        requestedRole === 'super_administrator';
      await assertGuardAccess(db, guard, actor, {
        permission: 'access:invitations:manage',
        operationKey: isPrivilegedInvite
          ? 'access.allowlist.director'
          : input.action === 'create_invite'
            ? 'access.invitation.create'
            : 'access.invitation.reissue',
      });
      const res = await createInvitation(
        db,
        actor,
        input.email,
        input.action === 'create_invite' ? input.roleKey : undefined,
        input.expiresInHours,
        {
          revokePreviousPending: input.action === 'reissue_invite',
          baseUrl: runtime.baseUrl,
        },
      );
      // Single-use token URL is returned once to creator over HTTPS/no-store (never logged or re-readable).
      const acceptUrl = `${runtime.baseUrl.replace(/\/+$/, '')}/accept-invite?token=${encodeURIComponent(res.rawToken)}`;
      return apiOk(
        {
          id: res.id,
          roleKey: res.roleKey,
          revokedPreviousCount: res.revokedPreviousCount,
          expiresAt: res.expiresAt.toISOString(),
          emailProvider: runtime.emailProvider,
          emailDelivery: res.emailDelivery ?? null,
          oneTimeInviteUrl: acceptUrl,
        },
        201,
      );
    }

    if (input.action === 'revoke_invite') {
      const [invRow] = await db
        .select({ roleKey: invitations.roleKey })
        .from(invitations)
        .where(eq(invitations.id, input.invitationId))
        .limit(1);
      const isPrivilegedInvite =
        !invRow || invRow.roleKey === 'director' || invRow.roleKey === 'super_administrator';
      await assertGuardAccess(db, guard, actor, {
        permission: 'access:invitations:manage',
        operationKey: isPrivilegedInvite ? 'access.allowlist.director' : 'access.invitation.revoke',
      });
      await revokeInvitation(db, actor, input.invitationId, input.confirmationPhrase);
      return apiOk({ revoked: true });
    }

    if (input.action === 'set_status') {
      const targetRoles = await db
        .select({ roleKey: userRoles.roleKey })
        .from(userRoles)
        .where(eq(userRoles.userId, input.targetUserId));
      const isPrivilegedTarget = targetRoles.some(
        (r) => r.roleKey === 'director' || r.roleKey === 'super_administrator',
      );
      await assertGuardAccess(db, guard, actor, {
        permission: 'access:users:suspend',
        operationKey: isPrivilegedTarget
          ? 'access.user.set_status_privileged'
          : 'access.user.set_status_non_privileged',
      });
      await setUserAccountStatus(
        db,
        actor,
        input.targetUserId,
        input.status,
        input.reason,
        input.confirmationPhrase,
      );
      return apiOk({ updated: true, status: input.status });
    }

    if (input.action === 'reassign_role') {
      await assertGuardAccess(db, guard, actor, {
        permission: 'access:roles:manage',
        operationKey: 'access.role.reassign',
      });
      const res = await reassignUserRole(
        db,
        actor,
        input.targetUserId,
        input.roleKey,
        input.reason,
        input.confirmationPhrase,
      );
      return apiOk({ updated: true, ...res });
    }

    if (input.action === 'set_permission_override') {
      await assertGuardAccess(db, guard, actor, {
        permission: 'access:roles:manage',
        operationKey: 'access.permission.override',
      });
      await setUserPermissionOverride(
        db,
        actor,
        input.targetUserId,
        input.permissionKey,
        input.effect,
        input.reason,
        input.confirmationPhrase,
      );
      return apiOk({ updated: true });
    }

    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Unsupported access action.',
      statusCode: 400,
    });
  } catch (err) {
    return apiError(err);
  }
}
