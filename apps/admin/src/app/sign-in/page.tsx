import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { AdminAuthFrame } from '../../components/admin-auth-frame';
import { SignInForm } from '../../components/sign-in-form';
import { getAdminGuard } from '../../lib/admin-context';

export const dynamic = 'force-dynamic';

export default async function SignInPage() {
  const guard = await getAdminGuard({ touchActivity: false });
  if (guard.status === 'ok') redirect('/');
  if (guard.status === 'locked') redirect('/session-locked');
  if (guard.status === 'mfa_enroll_required') redirect('/mfa/enroll');
  if (guard.status === 'mfa_verify_required') redirect('/mfa/verify');

  const { googleConfigured } = getAdminRuntimeEnv();

  return (
    <AdminAuthFrame
      title="Sign in"
      subtitle="Access is restricted to allowlisted, invited accounts with mandatory TOTP multi-factor authentication."
    >
      <Suspense fallback={<p className="font-sans text-sm text-text-secondary">Loading form…</p>}>
        <SignInForm googleConfigured={googleConfigured} />
      </Suspense>
    </AdminAuthFrame>
  );
}
