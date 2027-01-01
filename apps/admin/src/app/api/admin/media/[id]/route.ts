import type { NextRequest } from 'next/server';
import { deleteMediaAssetSafely } from '@arovyannt/auth';
import { apiError, apiOk, requireApiAuth } from '../../../../../lib/admin-context';
import { getMediaStorage } from '../../../../../lib/media-storage';

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db, actor } = await requireApiAuth(req, {
      permission: 'media:delete',
      operationKey: 'media.delete',
    });
    const { id } = await context.params;
    const { adapter } = getMediaStorage();
    await deleteMediaAssetSafely(db, actor, adapter, id);
    return apiOk({ deleted: true, id });
  } catch (err) {
    return apiError(err);
  }
}
