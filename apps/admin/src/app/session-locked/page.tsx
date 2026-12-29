import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { accounts, getAdminRuntimeEnv } from '@arovyannt/db';
import { AdminAuthFrame } from '../../components/admin-auth-frame';
import { SessionLockedForm } from '../../components/session-locked-form';
import { getAdminGuard } from '../../lib/admin-context';

export const dynamic = 'force-dynamic';

export default async function SessionLockedPage() {
  const guard = await getAdminGuard({ touchActivity: false });

  if (guard.status === 'ok') redirect('/');
  if (guard.status === 'mfa_verify_required') redirect('/mfa/verify');
  if (guard.status === 'mfa_enroll_required') redirect('/mfa/enroll');
  if (guard.status !== 'locked' || !guard.userId || !guard.email) {
    redirect('/sign-in');
  }

  const linkedAccounts = await guard.db
    .select({ providerId: accounts.providerId })
    .from(accounts)
    .where(eq(accounts.userId, guard.userId));
  const providers = new Set(linkedAccounts.map((a) => a.providerId));
  const { googleConfigured } = getAdminRuntimeEnv();

  return (
    <AdminAuthFrame
      title="Session locked"
      subtitle="Your session was locked by the server after 15 minutes of inactivity. Re-verify your identity to resume."
    >
      <Suspense fallback={<p className="font-sans text-sm text-text-secondary">Loading…</p>}>
        <SessionLockedForm
          email={guard.email}
          hasPassword={providers.has('credential')}
          hasGoogle={providers.has('google')}
          googleConfigured={googleConfigured}
        />
      </Suspense>
    </AdminAuthFrame>
  );
}
