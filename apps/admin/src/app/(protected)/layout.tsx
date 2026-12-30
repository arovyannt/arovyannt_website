import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { getAdminGuardForRequest } from '../../lib/admin-context';

export const dynamic = 'force-dynamic';

/**
 * Server-side auth gate executed BEFORE `(protected)/loading.tsx`'s `<Suspense>` boundary.
 * Ensures unauthenticated, locked, and pre-MFA requests return strict HTTP 307 redirects
 * rather than streaming an HTTP 200 loading skeleton first.
 * Uses React `cache()`-scoped `getAdminGuardForRequest` so child pages reuse the guard
 * within the same RSC render with zero duplicate database queries.
 */
export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  const guard = await getAdminGuardForRequest();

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

  return children;
}
