import type { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { mediaAssets } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, requireApiAuth } from '../../../../../../lib/admin-context';
import { getMediaStorage } from '../../../../../../lib/media-storage';

/**
 * Authenticated private media preview endpoint (never exposes public object URLs).
 */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { db } = await requireApiAuth(req, { permission: 'media:read' });
    const { id } = await context.params;
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
    if (!asset || asset.status !== 'ready') {
      throw new AppError({ code: 'NOT_FOUND', message: 'Media asset not found.', statusCode: 404 });
    }
    const { adapter } = getMediaStorage();
    const obj = await adapter.getObject(asset.objectKey);
    if (!obj) {
      throw new AppError({
        code: 'NOT_FOUND',
        message: 'Media bytes are unavailable in the active storage backend.',
        statusCode: 404,
      });
    }
    const disposition = asset.mediaKind === 'pdf' ? 'attachment' : 'inline';
    return new Response(new Uint8Array(obj.bytes), {
      status: 200,
      headers: {
        'Content-Type': asset.mimeType,
        'Content-Disposition': disposition,
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return apiError(err);
  }
}
