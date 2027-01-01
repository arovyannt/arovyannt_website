import type { NextRequest } from 'next/server';
import { registerMediaAsset } from '@arovyannt/auth';
import { getAdminRuntimeEnv } from '@arovyannt/db';
import { AppError } from '@arovyannt/utils';
import { apiError, apiOk, requireApiAuth } from '../../../../lib/admin-context';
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

    if (file.size > 15_728_640) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Uploaded file exceeds the maximum allowed size (10 MB images / 15 MB PDFs).',
        statusCode: 400,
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

    const { adapter, status } = getMediaStorage();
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
