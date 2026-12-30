import { redirect } from 'next/navigation';
import { AdminAuthFrame } from '../../../components/admin-auth-frame';
import { MfaVerifyForm } from '../../../components/mfa-verify-form';
import { getAdminGuard } from '../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export default async function MfaVerifyPage() {
  const guard = await getAdminGuard({ touchActivity: false });

  if (guard.status === 'ok') redirect('/');
  if (guard.status === 'locked') redirect('/session-locked');
  if (guard.status === 'mfa_enroll_required') redirect('/mfa/enroll');
  if (guard.status !== 'mfa_verify_required' || !guard.userId || !guard.email) {
    redirect('/sign-in');
  }

  return (
    <AdminAuthFrame
      title="Two-factor verification"
      subtitle="Enter your current 6-digit authenticator code or redeem a single-use recovery code."
    >
      <MfaVerifyForm email={guard.email} />
    </AdminAuthFrame>
  );
}
