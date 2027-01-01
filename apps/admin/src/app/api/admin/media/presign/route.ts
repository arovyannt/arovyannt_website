import type { NextRequest } from 'next/server';
import { consumeRateLimit, createPresignedMediaUpload } from '@arovyannt/auth';
import { MediaPresignRequestSchema } from '@arovyannt/contracts';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  requireApiAuth,
} from '../../../../../lib/admin-context';
import { getMediaStorage } from '../../../../../lib/media-storage';

export const dynamic = 'force-dynamic';

/**
 * Phase 1 of two-phase staged direct-to-storage upload (bypasses Vercel 4.5 MB limit).
 * Issues a short-lived (5m) presigned PUT URL strictly bound to env, key, MIME, and byte length.
 */
export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const { db, actor } = await requireApiAuth(req, { permission: 'media:upload' });

    const limit = await consumeRateLimit(db, `media-presign:${actor.userId}`, 30, 15 * 60 * 1000);
    if (!limit.allowed) {
      throw new AppError({
        code: 'RATE_LIMITED',
        message: 'Too many media upload requests. Please wait and try again.',
        statusCode: 429,
      });
    }

    const { presigner, status } = getMediaStorage();
    if (!presigner) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Direct presigned uploads are only active for live S3/R2 object storage.',
        statusCode: 400,
      });
    }

    const parsed = MediaPresignRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Invalid presigned upload request.',
        statusCode: 400,
      });
    }

    const env = getAdminRuntimeEnv();
    const envPrefix =
      env.appEnv === 'production' ||
      env.appEnv === 'staging' ||
      env.appEnv === 'preview' ||
      env.appEnv === 'test'
        ? env.appEnv
        : 'development';

    const result = await createPresignedMediaUpload(db, actor, presigner, {
      ...parsed.data,
      envPrefix,
    });
    return apiOk({ ...result, storageStatus: status }, 201);
  } catch (err) {
    return apiError(err);
  }
}
