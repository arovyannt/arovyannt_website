import 'server-only';
import { redirect } from 'next/navigation';
import type { PermissionKey } from '@arovyannt/contracts';
import { listNotificationsForUser } from '@arovyannt/auth';
import { getAdminGuard } from './admin-context';

export interface VerifiedAdminSession {
  userId: string;
  email: string;
  name: string;
  roles: string[];
  permissions: PermissionKey[];
  /** Fail-closed alias equal to `isCriticalFresh` (5-minute default). */
  isFresh: boolean;
  isRoutineFresh: boolean;
  isCriticalFresh: boolean;
  freshAuthPolicy: {
    routineMinutes: number;
    criticalMinutes: number;
  };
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
  const guard = await getAdminGuard({ touchActivity: options.touchActivity ?? true });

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

  const inbox = await listNotificationsForUser(guard.db, guard.userId, guard.email);

  return {
    userId: guard.userId,
    email: guard.email,
    name: guard.name ?? guard.email,
    roles: guard.roles ?? [],
    permissions: perms,
    isFresh: Boolean(guard.isCriticalFresh),
    isRoutineFresh: Boolean(guard.isRoutineFresh),
    isCriticalFresh: Boolean(guard.isCriticalFresh),
    freshAuthPolicy: {
      routineMinutes: guard.policy?.routineFreshAuthWindowMinutes ?? 40,
      criticalMinutes: guard.policy?.criticalFreshAuthWindowMinutes ?? 5,
    },
    unreadCount: inbox.unreadCount,
  };
}
