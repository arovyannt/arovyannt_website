import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import {
  ADMIN_SESSION_COOKIE,
  evaluateAdminSession,
  isSessionFreshForOperation,
  isSessionFreshForTier,
  requirePermission,
  type ActorContext,
  type SessionGuardResult,
} from '@arovyannt/auth';
import { getRequiredReauthTier, type PermissionKey, type ReauthTier } from '@arovyannt/contracts';
import { getAdminRuntimeEnv, getDb, type AppDb } from '@arovyannt/db';
import { AppError, createCorrelationId, nowUtcIso } from '@arovyannt/utils';

export const REAUTH_BIND_COOKIE = 'arovyannt_reauth_bind';
export const REAUTH_RETURN_COOKIE = 'arovyannt_reauth_return';

/**
 * Strict internal-route allowlist for post-OAuth urgent-publishing continuation.
 * Rejects protocol-relative URLs, external hosts, arbitrary queries, credentials, or draft text.
 */
export function sanitizeWorkflowReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^\/content\/ci_[a-f0-9]+(\?tab=workflow)?$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export async function getCookieSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(ADMIN_SESSION_COOKIE)?.value;
}

export async function getAdminGuard(
  options: { touchActivity?: boolean } = {},
): Promise<SessionGuardResult & { db: AppDb }> {
  const db = await getDb();
  const token = await getCookieSessionToken();
  const result = await evaluateAdminSession(db, token, options);
  return { ...result, db };
}

/**
 * Per-request (single RSC render) memoized session guard.
 * React `cache()` is strictly scoped to the current Server Component render tree —
 * ZERO cross-request or cross-user caching.
 */
export const getAdminGuardForRequest = cache(
  async (): Promise<SessionGuardResult & { db: AppDb }> => {
    return getAdminGuard({ touchActivity: true });
  },
);

/**
 * Enforces permission and D-35 tiered re-authentication against an already-resolved
 * session guard so API mutation handlers never re-run the full session DB waterfall twice.
 */
export async function assertGuardAccess(
  db: AppDb,
  guard: SessionGuardResult,
  actor: ActorContext,
  options: {
    permission?: PermissionKey;
    requireFresh?: boolean | ReauthTier;
    operationKey?: string;
  },
): Promise<void> {
  if (options.operationKey !== undefined) {
    const tier = getRequiredReauthTier(options.operationKey);
    if (!isSessionFreshForOperation(guard, options.operationKey)) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message:
          tier === 'critical'
            ? 'Fresh critical re-authentication (5-minute window) required for this operation.'
            : 'Fresh re-authentication required for this operation.',
        statusCode: 403,
      });
    }
  } else if (options.requireFresh) {
    // Boolean `true` and anything other than explicit `'routine'` ALWAYS enforces the stricter critical window.
    const tier: ReauthTier = options.requireFresh === 'routine' ? 'routine' : 'critical';
    if (!isSessionFreshForTier(guard, tier)) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message:
          tier === 'critical'
            ? 'Fresh critical re-authentication (5-minute window) required for this operation.'
            : 'Fresh re-authentication required for this operation.',
        statusCode: 403,
      });
    }
  }

  if (options.permission) {
    if (guard.permissions) {
      if (!guard.permissions.has(options.permission)) {
        await requirePermission(db, actor, options.permission);
      }
    } else {
      await requirePermission(db, actor, options.permission);
    }
  }
}

/**
 * CSRF / trusted-origin check for state-changing requests.
 */
export function assertTrustedOrigin(req: NextRequest): void {
  const origin = req.headers.get('origin');
  if (!origin) return; // Same-origin non-browser / server calls without Origin header
  const { trustedOrigins } = getAdminRuntimeEnv();
  const requestOrigin = req.nextUrl.origin;
  if (origin === requestOrigin || trustedOrigins.includes(origin)) return;
  throw new AppError({ code: 'FORBIDDEN', message: 'Untrusted request origin.', statusCode: 403 });
}

export function setSessionCookie(res: NextResponse, rawToken: string, expiresAt: Date): void {
  const { baseUrl } = getAdminRuntimeEnv();
  const isSecure = baseUrl.startsWith('https://');
  res.cookies.set(ADMIN_SESSION_COOKIE, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(ADMIN_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
}

export async function requireApiAuth(
  req: NextRequest,
  options: {
    permission?: PermissionKey;
    requireFresh?: boolean | ReauthTier;
    operationKey?: string;
    touchActivity?: boolean;
  } = {},
): Promise<{ db: AppDb; actor: ActorContext; guard: SessionGuardResult }> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    assertTrustedOrigin(req);
  }
  const guard = await getAdminGuard({ touchActivity: options.touchActivity });

  if (guard.status === 'locked') {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Session locked due to inactivity.',
      statusCode: 423,
    });
  }
  if (guard.status === 'mfa_enroll_required' || guard.status === 'mfa_verify_required') {
    throw new AppError({
      code: 'FORBIDDEN',
      message: 'Multi-factor authentication verification required.',
      statusCode: 403,
    });
  }
  if (guard.status !== 'ok' || !guard.userId || !guard.email) {
    throw new AppError({
      code: 'UNAUTHORIZED',
      message: 'Authentication required.',
      statusCode: 401,
    });
  }
  const actor: ActorContext = {
    userId: guard.userId,
    email: guard.email,
    role: guard.roles?.[0] ?? 'director',
    correlationId: req.headers.get('x-correlation-id') ?? createCorrelationId(),
  };

  await assertGuardAccess(guard.db, guard, actor, options);

  return { db: guard.db, actor, guard };
}

export function apiOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(
    { ok: true, data, meta: { timestamp: nowUtcIso() } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

export function apiError(err: unknown): NextResponse {
  const correlationId = createCorrelationId();
  if (err instanceof AppError) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: err.code, message: err.message, correlationId },
        meta: { timestamp: nowUtcIso() },
      },
      { status: err.statusCode, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Unable to complete the request safely.',
        correlationId,
      },
      meta: { timestamp: nowUtcIso() },
    },
    { status: 500, headers: { 'Cache-Control': 'no-store' } },
  );
}

export function getClientIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'local'
  );
}
