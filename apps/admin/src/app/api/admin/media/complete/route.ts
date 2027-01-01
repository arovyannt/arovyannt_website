import type { NextRequest } from 'next/server';
import { finalizePresignedMediaUpload } from '@arovyannt/auth';
import { MediaCompleteRequestSchema } from '@arovyannt/contracts';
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
 * Phase 2 of two-phase staged upload: verifies actual stored object size/signature,
 * optimizes images via Sharp, deduplicates per environment, and cleans staging object.
 */
export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const { db, actor } = await requireApiAuth(req, { permission: 'media:upload' });

    const parsed = MediaCompleteRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Invalid upload completion payload.',
        statusCode: 400,
      });
    }

    const { adapter, status } = getMediaStorage();
    const result = await finalizePresignedMediaUpload(db, actor, adapter, parsed.data.mediaAssetId);
    return apiOk({ ...result, storageStatus: status }, 200);
  } catch (err) {
    return apiError(err);
  }
}
