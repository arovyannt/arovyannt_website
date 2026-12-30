import 'server-only';
import { redirect } from 'next/navigation';
import type { PermissionKey } from '@arovyannt/contracts';
import { countUnreadNotificationsForUser, type EffectiveSessionPolicy } from '@arovyannt/auth';
import { getAdminGuard, getAdminGuardForRequest } from './admin-context';

export interface VerifiedAdminSession {
  sessionId: string;
  userId: string;
  email: string;
  name: string;
  roles: string[];
  permissions: PermissionKey[];
  twoFactorEnabled: boolean;
  /** Fail-closed alias equal to `isCriticalFresh` (5-minute default). */
  isFresh: boolean;
  isRoutineFresh: boolean;
  isCriticalFresh: boolean;
  freshAuthPolicy: {
    routineMinutes: number;
    criticalMinutes: number;
  };
  policy?: EffectiveSessionPolicy;
  unreadCount: number;
}

/**
 * Authoritative Server Component guard for protected Admin Console routes.
 * Redirects before querying or rendering any protected content.
 */
export async function requireAdminPage(
  permission?: PermissionKey,
  options: { touchActivity?: boolean } = {},
): Promise<VerifiedAdminSession> {
  const guard =
    options.touchActivity === false
      ? await getAdminGuard({ touchActivity: false })
      : await getAdminGuardForRequest();

  if (guard.status === 'locked') {
    redirect('/session-locked');
  }
  if (guard.status === 'mfa_enroll_required') {
    redirect('/mfa/enroll');
  }
  if (guard.status === 'mfa_verify_required') {
    redirect('/mfa/verify');
  }
  if (guard.status !== 'ok' || !guard.userId || !guard.email) {
    redirect('/sign-in');
  }

  const perms = Array.from(guard.permissions ?? []);
  if (permission && !guard.permissions?.has(permission)) {
    redirect('/?denied=1');
  }

  const unreadCount = perms.includes('notifications:read')
    ? await countUnreadNotificationsForUser(guard.db, guard.email)
    : 0;

  return {
    sessionId: guard.sessionId ?? '',
    userId: guard.userId,
    email: guard.email,
    name: guard.name ?? guard.email,
    roles: guard.roles ?? [],
    permissions: perms,
    twoFactorEnabled: Boolean(guard.twoFactorEnabled),
    isFresh: Boolean(guard.isCriticalFresh),
    isRoutineFresh: Boolean(guard.isRoutineFresh),
    isCriticalFresh: Boolean(guard.isCriticalFresh),
    freshAuthPolicy: {
      routineMinutes: guard.policy?.routineFreshAuthWindowMinutes ?? 40,
      criticalMinutes: guard.policy?.criticalFreshAuthWindowMinutes ?? 5,
    },
    policy: guard.policy,
    unreadCount,
  };
}
