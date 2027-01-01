import type { NextRequest } from 'next/server';
import { registerMediaAsset } from '@arovyannt/auth';
import {
  MEDIA_DIRECT_UPLOAD_MAX_BYTES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_PDF_MAX_BYTES,
} from '@arovyannt/contracts';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import {
  apiError,
  apiOk,
  assertTrustedOrigin,
  requireApiAuth,
} from '../../../../lib/admin-context';
import { listMediaInventory } from '../../../../lib/cms-queries';
import { getMediaStorage } from '../../../../lib/media-storage';

export async function GET(req: NextRequest) {
  try {
    const { db } = await requireApiAuth(req, { permission: 'media:read' });
    const sp = req.nextUrl.searchParams;
    const kind = sp.get('mediaKind');
    const data = await listMediaInventory(db, {
      q: sp.get('q') ?? undefined,
      mediaKind: kind === 'image' || kind === 'pdf' ? kind : undefined,
      page: Number(sp.get('page') ?? 1) || 1,
      pageSize: Number(sp.get('pageSize') ?? 12) || 12,
    });
    const { status } = getMediaStorage();
    return apiOk({ ...data, storageStatus: status });
  } catch (err) {
    return apiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertTrustedOrigin(req);
    const { db, actor } = await requireApiAuth(req, { permission: 'media:upload' });
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Select a valid image (PNG, JPEG, WebP, AVIF) or PDF file to upload.',
        statusCode: 400,
      });
    }

    const isPdf = file.type.trim().toLowerCase() === 'application/pdf';
    const maxAllowed = isPdf ? MEDIA_PDF_MAX_BYTES : MEDIA_IMAGE_MAX_BYTES;
    if (file.size > maxAllowed) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: isPdf
          ? 'PDF exceeds maximum allowed size of 10 MB.'
          : 'Image exceeds maximum allowed size of 5 MB.',
        statusCode: 400,
      });
    }

    const { adapter, status } = getMediaStorage();
    if (status.supportsPresignedUpload && file.size > MEDIA_DIRECT_UPLOAD_MAX_BYTES) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message:
          'Files larger than 4 MB must use the staged presigned upload flow for hosting compatibility.',
        statusCode: 413,
      });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const altText = String(form.get('altText') ?? '');
    const caption = String(form.get('caption') ?? '');
    const env = getAdminRuntimeEnv();
    const envPrefix =
      env.appEnv === 'production' ||
      env.appEnv === 'staging' ||
      env.appEnv === 'preview' ||
      env.appEnv === 'test'
        ? env.appEnv
        : 'development';

    const result = await registerMediaAsset(db, actor, adapter, {
      bytes,
      declaredMimeType: file.type,
      filename: file.name,
      envPrefix,
      altText,
      caption,
    });
    return apiOk({ ...result, storageStatus: status }, 201);
  } catch (err) {
    return apiError(err);
  }
}
