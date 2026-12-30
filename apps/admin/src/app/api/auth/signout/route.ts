import { type NextRequest } from 'next/server';
import { revokeSessionById } from '@arovyannt/auth';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  clearSessionCookie,
  getAdminGuard,
} from '../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const guard = await getAdminGuard({ touchActivity: false });
    if (guard.sessionId && guard.userId) {
      await revokeSessionById(guard.db, guard.userId, guard.sessionId);
    }
    const res = apiOk({ signedOut: true });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    return apiError(err);
  }
}
