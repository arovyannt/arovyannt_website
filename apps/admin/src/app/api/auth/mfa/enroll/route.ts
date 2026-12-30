import { type NextRequest } from 'next/server';
import QRCode from 'qrcode';
import { beginTotpEnrollment, finalizeTotpEnrollment } from '@arovyannt/auth';
import { TotpCodeSchema } from '@arovyannt/contracts';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  getAdminGuard,
} from '../../../../../lib/admin-context';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const guard = await getAdminGuard({ touchActivity: true });
    if (
      (guard.status !== 'mfa_enroll_required' && guard.status !== 'ok') ||
      !guard.userId ||
      !guard.email
    ) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Sign in before enrolling MFA.',
        statusCode: 401,
      });
    }

    const { secretBase32, otpauthUri } = await beginTotpEnrollment(
      guard.db,
      guard.userId,
      guard.email,
    );
    // Generate QR locally as SVG data URL — zero third-party QR API secret leakage.
    const qrDataUrl = await QRCode.toDataURL(otpauthUri, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
      color: { dark: '#0B2E1E', light: '#FFFFFF' },
    });

    return apiOk({ secretBase32, qrDataUrl });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const guard = await getAdminGuard({ touchActivity: true });
    if (
      (guard.status !== 'mfa_enroll_required' && guard.status !== 'ok') ||
      !guard.userId ||
      !guard.sessionId
    ) {
      throw new AppError({
        code: 'UNAUTHORIZED',
        message: 'Sign in before confirming MFA.',
        statusCode: 401,
      });
    }

    const raw = (await req.json()) as { code?: string };
    const parsed = TotpCodeSchema.safeParse(raw.code);
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid code.',
        statusCode: 400,
      });
    }

    const { recoveryCodes } = await finalizeTotpEnrollment(
      guard.db,
      guard.userId,
      guard.sessionId,
      parsed.data,
    );
    return apiOk({ enrolled: true, recoveryCodes });
  } catch (err) {
    return apiError(err);
  }
}
