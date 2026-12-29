import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { eq } from 'drizzle-orm';
import {
  accounts,
  emailAllowlist,
  getAdminRuntimeEnv,
  getServerEnv,
  sessions,
  users,
  verifications,
  type AppDb,
} from '@arovyannt/db';
import { createLogger } from '@arovyannt/utils';

const authLogger = createLogger('admin');

/**
 * Better Auth 1.7.32 server factory using Drizzle PostgreSQL adapter.
 *
 * Security hardening:
 * - `disableSignUp: true` (invitation-only account creation; no public registration).
 * - Google OAuth uses PKCE + state + nonce, `disableImplicitSignUp: true`, and
 *   databaseHooks enforce allowlist + active status + `mfaVerifiedAt: null` on every
 *   Better Auth session row so Google OAuth NEVER bypasses mandatory application TOTP.
 * - Secure, HttpOnly, SameSite=Lax cookies with absolute expiry (12h proposed).
 * - Note: Better Auth secret & encryption key must be >= 32 chars in staging/production.
 */
export function createAuth(db: AppDb) {
  const runtime = getAdminRuntimeEnv();
  const raw = getServerEnv();
  const isHostedHttps = runtime.baseUrl.startsWith('https://');

  const socialProviders =
    raw.GOOGLE_CLIENT_ID && raw.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: raw.GOOGLE_CLIENT_ID,
            clientSecret: raw.GOOGLE_CLIENT_SECRET,
            disableImplicitSignUp: true,
          },
        }
      : undefined;

  return betterAuth({
    appName: 'AROVYANNT Admin',
    baseURL: runtime.baseUrl,
    secret: runtime.authSecret || 'dev-only-ephemeral-secret-not-for-production-32chars',
    trustedOrigins: runtime.trustedOrigins,
    onAPIError: {
      // Always redirect Better Auth error responses to the branded Admin sign-in screen
      // rather than rendering Better Auth's default HTML error page.
      errorURL: `${runtime.baseUrl.replace(/\/+$/, '')}/sign-in`,
      onError: async (error) => {
        const errObj = error as {
          status?: unknown;
          statusCode?: unknown;
          body?: { code?: unknown };
        };
        const safeCode =
          typeof errObj?.body?.code === 'string'
            ? errObj.body.code.slice(0, 64)
            : error instanceof Error
              ? error.name.slice(0, 64)
              : 'unknown_auth_error';
        const safeStatus =
          typeof errObj?.statusCode === 'number'
            ? errObj.statusCode
            : typeof errObj?.status === 'number'
              ? errObj.status
              : undefined;
        authLogger.warn('Better Auth error redirected to branded sign-in page', {
          errorCode: safeCode,
          ...(safeStatus !== undefined ? { statusCode: safeStatus } : {}),
        });
      },
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    ...(socialProviders ? { socialProviders } : {}),
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ['google'],
        // Never auto-link based on unverified emails.
        allowDifferentEmails: false,
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const normalized = user.email.trim().toLowerCase();
            const [allow] = await db
              .select({ status: emailAllowlist.status })
              .from(emailAllowlist)
              .where(eq(emailAllowlist.email, normalized))
              .limit(1);
            if (!allow || allow.status !== 'allowed') {
              return false;
            }
            return {
              data: {
                ...user,
                email: normalized,
              },
            };
          },
        },
      },
      account: {
        create: {
          before: async (account) => {
            if (account.providerId !== 'google') {
              return true;
            }
            // Enforce active, verified, allowlisted identity before linking any Google OAuth account.
            const [user] = await db
              .select({
                id: users.id,
                email: users.email,
                emailVerified: users.emailVerified,
                status: users.status,
              })
              .from(users)
              .where(eq(users.id, account.userId))
              .limit(1);
            if (!user || !user.emailVerified || user.status !== 'active') {
              return false;
            }
            const [allow] = await db
              .select({ status: emailAllowlist.status })
              .from(emailAllowlist)
              .where(eq(emailAllowlist.email, user.email.toLowerCase()))
              .limit(1);
            if (!allow || allow.status !== 'allowed') {
              return false;
            }
            return true;
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [user] = await db
              .select({ id: users.id, email: users.email, status: users.status })
              .from(users)
              .where(eq(users.id, session.userId))
              .limit(1);
            if (!user || user.status !== 'active') {
              authLogger.warn('Better Auth session creation blocked by account status policy', {
                reason: user ? 'account_inactive' : 'account_missing',
              });
              return false;
            }
            const [allow] = await db
              .select({ status: emailAllowlist.status })
              .from(emailAllowlist)
              .where(eq(emailAllowlist.email, user.email.toLowerCase()))
              .limit(1);
            if (!allow || allow.status !== 'allowed') {
              authLogger.warn('Better Auth session creation blocked by allowlist policy', {
                reason: allow ? 'allowlist_revoked' : 'allowlist_missing',
              });
              return false;
            }
            const now = new Date();
            // Always clear MFA verification & freshness so OAuth/Better Auth sessions
            // must pass mandatory application-level TOTP before accessing admin routes.
            return {
              data: {
                ...session,
                mfaVerifiedAt: null,
                lockedAt: null,
                lastActiveAt: now,
                freshUntil: null,
              },
            };
          },
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 12, // 12 hours absolute expiry (proposed)
      updateAge: 60 * 60 * 24, // Disable sliding expiry — 15m inactivity lock is server-enforced
      freshAge: 60 * 5, // 5 minutes fresh auth window (proposed)
      cookieCache: {
        enabled: false, // Always validate authoritatively against PostgreSQL
      },
    },
    advanced: {
      cookiePrefix: 'arovyannt_admin',
      useSecureCookies: isHostedHttps,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax',
        secure: isHostedHttps,
        path: '/',
      },
    },
  });
}
