import { redirect } from 'next/navigation';
import { AdminAuthFrame } from '../../../components/admin-auth-frame';
import { MfaEnrollForm } from '../../../components/mfa-enroll-form';
import { getAdminGuard } from '../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export default async function MfaEnrollPage() {
  const guard = await getAdminGuard({ touchActivity: false });

  if (guard.status === 'ok') redirect('/');
  if (guard.status === 'locked') redirect('/session-locked');
  if (guard.status === 'mfa_verify_required') redirect('/mfa/verify');
  if (guard.status !== 'mfa_enroll_required' || !guard.userId || !guard.email) {
    redirect('/sign-in');
  }

  return (
    <AdminAuthFrame
      title="Enroll Authenticator (TOTP)"
      subtitle="Scan the QR code with Google Authenticator or any RFC 6238 authenticator app, then enter the 6-digit verification code."
    >
      <MfaEnrollForm email={guard.email} />
    </AdminAuthFrame>
  );
}
