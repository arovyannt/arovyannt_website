import { and, eq, like } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import {
  createAuth,
  createServerSession,
  getUserRoles,
  recordAuditEvent,
  sha256Hex,
} from '@arovyannt/auth';
import {
  emailAllowlist,
  getAdminRuntimeEnv,
  getDb,
  sessions,
  users,
  verifications,
} from '@arovyannt/db';
import {
  REAUTH_BIND_COOKIE,
  REAUTH_RETURN_COOKIE,
  getClientIp,
  sanitizeWorkflowReturnPath,
  setSessionCookie,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

/**
 * Exchanges a verified Better Auth Google OAuth session into either:
 * 1. Normal sign-in (`intent !== 'reauth'`): mints authoritative app session with `mfaVerified: false`.
 * 2. Locked-session re-authentication (`intent === 'reauth'`): strictly verifies the Google identity
 *    matches the original locked session's `userId` and `email` (preventing account switching),
 *    clears the lock while resetting `mfaVerifiedAt = null` so mandatory TOTP runs next.
 */
export async function GET(req: NextRequest) {
  const { baseUrl } = getAdminRuntimeEnv();
  const isReauth = req.nextUrl.searchParams.get('intent') === 'reauth';
  const signInErrorUrl = new URL('/sign-in?error=oauth_not_authorized', baseUrl);
  const reauthMismatchUrl = new URL('/session-locked?error=identity_mismatch', baseUrl);

  const clearReauthCookie = (res: NextResponse) => {
    res.cookies.set(REAUTH_BIND_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    res.cookies.delete('arovyannt_admin.session_token');
    res.cookies.delete('__Secure-arovyannt_admin.session_token');
    return res;
  };

  try {
    const db = await getDb();
    const auth = createAuth(db);
    const baSession = await auth.api.getSession({ headers: req.headers });

    if (!baSession?.user?.id || !baSession?.session?.id) {
      return clearReauthCookie(
        NextResponse.redirect(isReauth ? reauthMismatchUrl : signInErrorUrl),
      );
    }

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        status: users.status,
        twoFactorEnabled: users.twoFactorEnabled,
      })
      .from(users)
      .where(eq(users.id, baSession.user.id))
      .limit(1);

    if (!user || !user.emailVerified || user.status !== 'active') {
      await db.delete(sessions).where(eq(sessions.id, baSession.session.id));
      return clearReauthCookie(
        NextResponse.redirect(isReauth ? reauthMismatchUrl : signInErrorUrl),
      );
    }

    const [allow] = await db
      .select({ status: emailAllowlist.status })
      .from(emailAllowlist)
      .where(eq(emailAllowlist.email, user.email.toLowerCase()))
      .limit(1);

    if (!allow || allow.status !== 'allowed') {
      await db.delete(sessions).where(eq(sessions.id, baSession.session.id));
      await recordAuditEvent(db, {
        actorId: user.id,
        actorRole: 'anonymous',
        category: 'auth',
        action: 'auth.google_oauth_denied_allowlist',
        outcome: 'denied',
        entityType: 'user',
        entityId: user.id,
      });
      return clearReauthCookie(
        NextResponse.redirect(isReauth ? reauthMismatchUrl : signInErrorUrl),
      );
    }

    const roles = await getUserRoles(db, user.id);
    const primaryRole = roles[0] ?? 'unknown';

    // Handle locked-session Google re-authentication with strict identity binding.
    if (isReauth) {
      await db.delete(sessions).where(eq(sessions.id, baSession.session.id));
      const rawBind = req.cookies.get(REAUTH_BIND_COOKIE)?.value;
      if (!rawBind) {
        return clearReauthCookie(NextResponse.redirect(reauthMismatchUrl));
      }
      const bindHash = sha256Hex(rawBind);
      const now = new Date();

      const allBindRows = await db
        .select()
        .from(verifications)
        .where(like(verifications.identifier, 'reauth-bind:%'));
      const matchedRow = allBindRows.find((row) => {
        if (!row.identifier.startsWith('reauth-bind:')) return false;
        try {
          const parsed = JSON.parse(row.value) as { bindHash?: string };
          return parsed.bindHash === bindHash;
        } catch {
          return false;
        }
      });

      if (!matchedRow || matchedRow.expiresAt.getTime() <= now.getTime()) {
        if (matchedRow) {
          await db.delete(verifications).where(eq(verifications.id, matchedRow.id));
        }
        return clearReauthCookie(NextResponse.redirect(reauthMismatchUrl));
      }

      const bound = JSON.parse(matchedRow.value) as {
        sessionId: string;
        userId: string;
        email: string;
        returnPath?: string;
      };
      // Consume single-use binding row atomically.
      const consumed = await db
        .delete(verifications)
        .where(and(eq(verifications.id, matchedRow.id), eq(verifications.value, matchedRow.value)))
        .returning({ id: verifications.id });
      if (consumed.length === 0) {
        return clearReauthCookie(NextResponse.redirect(reauthMismatchUrl));
      }

      // Reject account switching / identity mismatch strictly — original locked session stays locked.
      if (bound.userId !== user.id || bound.email !== user.email.toLowerCase()) {
        await recordAuditEvent(db, {
          actorId: bound.userId,
          actorRole: primaryRole,
          category: 'security',
          action: 'auth.reauth_identity_mismatch',
          outcome: 'denied',
          entityType: 'session',
          entityId: bound.sessionId,
          metadata: { reason: 'google_account_mismatch' },
        });
        return clearReauthCookie(NextResponse.redirect(reauthMismatchUrl));
      }

      // Unlock original session into MFA challenge state (mandatory TOTP still required!).
      const updated = await db
        .update(sessions)
        .set({
          lockedAt: null,
          lastActiveAt: now,
          mfaVerifiedAt: null,
          freshUntil: null,
          updatedAt: now,
        })
        .where(and(eq(sessions.id, bound.sessionId), eq(sessions.userId, bound.userId)))
        .returning({ id: sessions.id });

      if (updated.length === 0) {
        return clearReauthCookie(NextResponse.redirect(signInErrorUrl));
      }

      await recordAuditEvent(db, {
        actorId: user.id,
        actorRole: primaryRole,
        category: 'auth',
        action: 'auth.google_reauth_primary_ok',
        outcome: 'success',
        entityType: 'session',
        entityId: bound.sessionId,
      });

      const nextPath = user.twoFactorEnabled ? '/mfa/verify' : '/mfa/enroll';
      const res = clearReauthCookie(NextResponse.redirect(new URL(nextPath, baseUrl)));
      const safeReturn = sanitizeWorkflowReturnPath(bound.returnPath);
      if (safeReturn) {
        res.cookies.set(REAUTH_RETURN_COOKIE, safeReturn, {
          httpOnly: true,
          sameSite: 'lax',
          secure: baseUrl.startsWith('https://'),
          path: '/',
          maxAge: 600,
        });
      }
      return res;
    }

    // Standard Google sign-in flow: remove transient Better Auth session and mint app session.
    await db.delete(sessions).where(eq(sessions.id, baSession.session.id));
    const appSession = await createServerSession(db, user.id, {
      ipAddress: getClientIp(req),
      userAgent: req.headers.get('user-agent') ?? undefined,
      mfaVerified: false, // Mandatory MFA cannot be skipped by Google OAuth.
    });

    await recordAuditEvent(db, {
      actorId: user.id,
      actorRole: primaryRole,
      category: 'auth',
      action: 'auth.google_oauth_primary_ok',
      outcome: 'success',
      entityType: 'session',
      entityId: appSession.sessionId,
    });

    const nextPath = user.twoFactorEnabled ? '/mfa/verify' : '/mfa/enroll';
    const res = NextResponse.redirect(new URL(nextPath, baseUrl));
    setSessionCookie(res, appSession.rawToken, appSession.expiresAt);
    res.cookies.delete('arovyannt_admin.session_token');
    res.cookies.delete('__Secure-arovyannt_admin.session_token');
    return res;
  } catch {
    return clearReauthCookie(NextResponse.redirect(isReauth ? reauthMismatchUrl : signInErrorUrl));
  }
}
