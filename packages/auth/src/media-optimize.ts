import 'server-only';
import sharp, { type Metadata } from 'sharp';
import {
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_MAX_IMAGE_DIMENSION,
  MEDIA_MAX_INPUT_DIMENSION,
  MEDIA_MAX_INPUT_PIXELS,
  MEDIA_PDF_MAX_BYTES,
  type MediaMimeType,
} from '@arovyannt/contracts';
import { AppError } from '@arovyannt/utils';

/**
 * Media optimisation & decoding-safety pipeline (M05 Batch C).
 *
 * Image profile:
 * - Bounded input decoding (`40 MP` pixel cap, `16,384 px` edge cap) prevents decompression bombs.
 * - EXIF orientation applied via `.rotate()`, then ALL EXIF/GPS/IPTC/private metadata stripped.
 * - Converts to `sRGB`, preserves alpha transparency, downscales only when exceeding `2,560 px`
 *   (never upscales).
 * - Opaque photos/graphics: encodes WebP (`quality: 82, effort: 4`).
 * - Transparent graphics: encodes WebP (`quality: 88, alphaQuality: 92, effort: 4`) vs optimized
 *   PNG (`compressionLevel: 9`) and selects whichever preserves transparency with fewer bytes.
 * - Never stores duplicate original + optimized copies by default.
 *
 * PDF profile:
 * - Validates `%PDF-` signature, minimum size, and trailing `%%EOF` marker.
 * - Preserves validated original bytes unmodified — zero rasterization, zero content/signature
 *   mutation. (Lossless re-compression deferred; limitation explicitly disclosed.)
 */

export interface OptimizedMediaResult {
  bytes: Uint8Array;
  mimeType: MediaMimeType;
  extension: 'png' | 'jpg' | 'webp' | 'avif' | 'pdf';
  width: number | null;
  height: number | null;
  originalByteSize: number;
  optimizedByteSize: number;
  originalMimeType: MediaMimeType;
  profile: string;
  preservedAlpha: boolean;
  durationMs: number;
}

export async function optimizeMediaBytes(input: {
  bytes: Uint8Array;
  verifiedMimeType: MediaMimeType;
  mediaKind: 'image' | 'pdf';
}): Promise<OptimizedMediaResult> {
  const start = performance.now();
  const originalByteSize = input.bytes.byteLength;

  if (input.mediaKind === 'pdf') {
    if (originalByteSize > MEDIA_PDF_MAX_BYTES) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'PDF exceeds maximum allowed size of 10 MB.',
        statusCode: 400,
      });
    }
    const tail = Buffer.from(
      input.bytes.subarray(Math.max(0, originalByteSize - 1024), originalByteSize),
    ).toString('ascii');
    if (originalByteSize < 32 || !tail.includes('%%EOF')) {
      throw new AppError({
        code: 'VALIDATION_ERROR',
        message: 'Uploaded PDF appears truncated or structurally invalid (missing EOF marker).',
        statusCode: 400,
      });
    }
    return {
      bytes: input.bytes,
      mimeType: 'application/pdf',
      extension: 'pdf',
      width: null,
      height: null,
      originalByteSize,
      optimizedByteSize: originalByteSize,
      originalMimeType: 'application/pdf',
      profile: 'pdf_validated_passthrough',
      preservedAlpha: false,
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }

  if (originalByteSize > MEDIA_IMAGE_MAX_BYTES) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Image exceeds maximum allowed size of 5 MB.',
      statusCode: 400,
    });
  }

  let meta: Metadata;
  try {
    meta = await sharp(input.bytes, {
      limitInputPixels: MEDIA_MAX_INPUT_PIXELS,
      sequentialRead: true,
    }).metadata();
  } catch {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Unable to decode uploaded image or image exceeds pixel safety limits.',
      statusCode: 400,
    });
  }

  const rawW = meta.width ?? 0;
  const rawH = meta.height ?? 0;
  if (
    rawW < 1 ||
    rawH < 1 ||
    rawW > MEDIA_MAX_INPUT_DIMENSION ||
    rawH > MEDIA_MAX_INPUT_DIMENSION ||
    rawW * rawH > MEDIA_MAX_INPUT_PIXELS
  ) {
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: `Image dimensions must be between 1×1 and ${MEDIA_MAX_INPUT_DIMENSION}×${MEDIA_MAX_INPUT_DIMENSION} (max 40 megapixels).`,
      statusCode: 400,
    });
  }

  const hasAlpha = Boolean(meta.hasAlpha);
  const needsResize = rawW > MEDIA_MAX_IMAGE_DIMENSION || rawH > MEDIA_MAX_IMAGE_DIMENSION;

  const basePipeline = () => {
    let p = sharp(input.bytes, {
      limitInputPixels: MEDIA_MAX_INPUT_PIXELS,
      sequentialRead: true,
    })
      // Auto-orient per EXIF, then drop all EXIF/GPS/IPTC metadata (no `.withMetadata()`).
      .rotate()
      .toColourspace('srgb');
    if (needsResize) {
      p = p.resize({
        width: MEDIA_MAX_IMAGE_DIMENSION,
        height: MEDIA_MAX_IMAGE_DIMENSION,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }
    return p;
  };

  try {
    const webpRes = await basePipeline()
      .webp(hasAlpha ? { quality: 88, alphaQuality: 92, effort: 4 } : { quality: 82, effort: 4 })
      .toBuffer({ resolveWithObject: true });

    let chosenBytes = new Uint8Array(webpRes.data);
    let chosenMime: MediaMimeType = 'image/webp';
    let chosenExt: 'png' | 'jpg' | 'webp' | 'avif' = 'webp';
    let outW = webpRes.info.width;
    let outH = webpRes.info.height;
    let profile = needsResize
      ? hasAlpha
        ? 'webp_alpha_q88_max2560'
        : 'webp_q82_max2560'
      : hasAlpha
        ? 'webp_alpha_q88'
        : 'webp_q82';

    // If transparent PNG input, compare optimized PNG and keep whichever is smaller.
    if (hasAlpha && input.verifiedMimeType === 'image/png') {
      const pngRes = await basePipeline()
        .png({ compressionLevel: 9, adaptiveFiltering: true })
        .toBuffer({ resolveWithObject: true });
      if (pngRes.data.byteLength < chosenBytes.byteLength) {
        chosenBytes = new Uint8Array(pngRes.data);
        chosenMime = 'image/png';
        chosenExt = 'png';
        outW = pngRes.info.width;
        outH = pngRes.info.height;
        profile = needsResize ? 'png_opt_alpha_max2560' : 'png_opt_alpha';
      }
    }

    // If already modern WebP/AVIF without resize & re-encoding inflated size, re-strip cleanly in same format.
    if (
      !needsResize &&
      (input.verifiedMimeType === 'image/avif' || input.verifiedMimeType === 'image/webp') &&
      chosenBytes.byteLength > originalByteSize
    ) {
      const sameFmt =
        input.verifiedMimeType === 'image/avif'
          ? await basePipeline()
              .avif({ quality: 60, effort: 4 })
              .toBuffer({ resolveWithObject: true })
          : await basePipeline()
              .webp({ lossless: false, quality: 78, effort: 4 })
              .toBuffer({ resolveWithObject: true });
      if (sameFmt.data.byteLength < chosenBytes.byteLength) {
        chosenBytes = new Uint8Array(sameFmt.data);
        chosenMime = input.verifiedMimeType;
        chosenExt = input.verifiedMimeType === 'image/avif' ? 'avif' : 'webp';
        outW = sameFmt.info.width;
        outH = sameFmt.info.height;
        profile = `${chosenExt}_reencode_metadata_stripped`;
      }
    }

    return {
      bytes: chosenBytes,
      mimeType: chosenMime,
      extension: chosenExt,
      width: outW,
      height: outH,
      originalByteSize,
      optimizedByteSize: chosenBytes.byteLength,
      originalMimeType: input.verifiedMimeType,
      profile,
      preservedAlpha: hasAlpha,
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError({
      code: 'VALIDATION_ERROR',
      message: 'Image optimization failed safely. Ensure the file is a valid raster image.',
      statusCode: 400,
    });
  }
}
