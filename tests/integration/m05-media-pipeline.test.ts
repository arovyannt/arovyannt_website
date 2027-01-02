import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  InMemoryMediaStorageAdapter,
  createPresignedMediaUpload,
  deleteMediaAssetSafely,
  finalizePresignedMediaUpload,
  optimizeMediaBytes,
  registerMediaAsset,
  type ActorContext,
  type PresigningMediaStorageAdapter,
} from '@arovyannt/auth';
import {
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_PDF_MAX_BYTES,
  type MediaMimeType,
} from '@arovyannt/contracts';
import {
  emailAllowlist,
  mediaAssets,
  mediaObjects,
  seedDatabase,
  userRoles,
  users,
  type AppDb,
} from '@arovyannt/db';
import * as schema from '@arovyannt/db/schema';

class PresigningMemoryAdapter
  extends InMemoryMediaStorageAdapter
  implements PresigningMediaStorageAdapter
{
  async createPresignedUploadUrl(input: {
    objectKey: string;
    contentType: MediaMimeType;
    contentLength: number;
    expiresInSeconds: number;
  }) {
    return {
      uploadUrl: `https://storage.test.invalid/${input.objectKey}?expires=${input.expiresInSeconds}`,
      requiredHeaders: {
        'Content-Type': input.contentType,
        'Content-Length': String(input.contentLength),
      },
    };
  }
}

function makeValidPdf(): Uint8Array {
  const txt =
    '%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n';
  return Buffer.from(txt, 'ascii');
}

async function setupDb() {
  const client = new PGlite();
  await client.waitReady;
  const dir = path.resolve(process.cwd(), 'packages/db/drizzle');
  for (const file of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const stmt of raw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean)) {
      await client.exec(stmt);
    }
  }
  const db = drizzlePglite(client, { schema }) as unknown as AppDb;
  await seedDatabase(db, { appEnv: 'test' });

  for (const u of [
    { id: 'u_cm1', email: 'cm1@test.arovyannt.invalid', name: 'CM One' },
    { id: 'u_cm2', email: 'cm2@test.arovyannt.invalid', name: 'CM Two' },
    {
      id: 'u_adm',
      email: 'adm@test.arovyannt.invalid',
      name: 'Super Admin One',
      role: 'super_administrator' as const,
    },
  ]) {
    const role = u.role ?? ('content_manager' as const);
    await db.insert(users).values({ id: u.id, name: u.name, email: u.email, status: 'active' });
    await db
      .insert(emailAllowlist)
      .values({ id: `al_${u.id}`, email: u.email, roleKey: role, status: 'allowed' });
    await db.insert(userRoles).values({ userId: u.id, roleKey: role });
  }

  const cm1: ActorContext = {
    userId: 'u_cm1',
    email: 'cm1@test.arovyannt.invalid',
    role: 'content_manager',
  };
  const cm2: ActorContext = {
    userId: 'u_cm2',
    email: 'cm2@test.arovyannt.invalid',
    role: 'content_manager',
  };
  const adm: ActorContext = {
    userId: 'u_adm',
    email: 'adm@test.arovyannt.invalid',
    role: 'super_administrator',
  };
  return { client, db, cm1, cm2, adm };
}

describe('M05 Batch C — Media optimization, revised caps, dedup & staged presigned upload', () => {
  it('optimizes synthetic JPEG photo, transparent PNG, and already-small WebP while validating PDFs', async () => {
    // 1. Oversized photo-like JPEG (3200x2000 noisy gradient -> downscaled <= 2560, stripped, WebP)
    const width = 3200;
    const height = 2000;
    const rawPhoto = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3;
        rawPhoto[i] = (x * 7 + y * 3) & 255;
        rawPhoto[i + 1] = (x * 2 + y * 11) & 255;
        rawPhoto[i + 2] = (x * 5 + y * 5) & 255;
      }
    }
    const jpegBuf = await sharp(rawPhoto, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 92 })
      .toBuffer();
    const photoOpt = await optimizeMediaBytes({
      bytes: jpegBuf,
      verifiedMimeType: 'image/jpeg',
      mediaKind: 'image',
    });
    expect(photoOpt.width).toBeLessThanOrEqual(2560);
    expect(photoOpt.height).toBeLessThanOrEqual(2560);
    expect(photoOpt.mimeType).toBe('image/webp');
    expect(photoOpt.optimizedByteSize).toBeLessThan(jpegBuf.byteLength);

    // 2. Transparent PNG -> preserves alpha channel
    const pngAlphaBuf = await sharp({
      create: {
        width: 600,
        height: 600,
        channels: 4,
        background: { r: 11, g: 46, b: 30, alpha: 0.4 },
      },
    })
      .png({ compressionLevel: 1 })
      .toBuffer();
    const alphaOpt = await optimizeMediaBytes({
      bytes: pngAlphaBuf,
      verifiedMimeType: 'image/png',
      mediaKind: 'image',
    });
    expect(alphaOpt.preservedAlpha).toBe(true);
    expect(alphaOpt.width).toBe(600);
    expect(alphaOpt.height).toBe(600);
    const outMeta = await sharp(alphaOpt.bytes).metadata();
    expect(outMeta.hasAlpha).toBe(true);

    // 3. Small WebP -> never upscaled
    const smallWebp = await sharp({
      create: { width: 120, height: 80, channels: 3, background: { r: 78, g: 122, b: 91 } },
    })
      .webp({ quality: 80 })
      .toBuffer();
    const webpOpt = await optimizeMediaBytes({
      bytes: smallWebp,
      verifiedMimeType: 'image/webp',
      mediaKind: 'image',
    });
    expect(webpOpt.width).toBe(120);
    expect(webpOpt.height).toBe(80);

    // 4. PDF validated passthrough & truncated PDF rejected
    const pdf = makeValidPdf();
    const pdfOpt = await optimizeMediaBytes({
      bytes: pdf,
      verifiedMimeType: 'application/pdf',
      mediaKind: 'pdf',
    });
    expect(pdfOpt.profile).toBe('pdf_validated_passthrough');
    expect(Buffer.from(pdfOpt.bytes).equals(Buffer.from(pdf))).toBe(true);
    await expect(
      optimizeMediaBytes({
        bytes: Buffer.from('%PDF-1.4\n' + 'x'.repeat(80), 'ascii'),
        verifiedMimeType: 'application/pdf',
        mediaKind: 'pdf',
      }),
    ).rejects.toThrow(/EOF/i);

    // 5. Revised caps: 5 MB image / 10 MB PDF
    expect(MEDIA_IMAGE_MAX_BYTES).toBe(5_242_880);
    expect(MEDIA_PDF_MAX_BYTES).toBe(10_485_760);
    await expect(
      optimizeMediaBytes({
        bytes: new Uint8Array(MEDIA_IMAGE_MAX_BYTES + 1),
        verifiedMimeType: 'image/jpeg',
        mediaKind: 'image',
      }),
    ).rejects.toThrow(/5 MB/i);
    await expect(
      optimizeMediaBytes({
        bytes: new Uint8Array(MEDIA_PDF_MAX_BYTES + 1),
        verifiedMimeType: 'application/pdf',
        mediaKind: 'pdf',
      }),
    ).rejects.toThrow(/10 MB/i);
  });

  it('deduplicates per environment, isolates cross-env, protects shared objects, and handles staged uploads', async () => {
    const { client, db, cm1, cm2, adm } = await setupDb();
    try {
      const storage = new PresigningMemoryAdapter();
      const samplePng = await sharp({
        create: {
          width: 200,
          height: 150,
          channels: 4,
          background: { r: 143, g: 227, b: 136, alpha: 0.7 },
        },
      })
        .png()
        .toBuffer();

      // Upload 1 in development
      const a1 = await registerMediaAsset(db, cm1, storage, {
        bytes: samplePng,
        declaredMimeType: 'image/png',
        filename: 'brand-a.png',
        envPrefix: 'development',
        altText: 'User A alt text',
      });
      expect(a1.deduplicated).toBe(false);

      // Upload 2 (identical bytes, different owner/altText) in development -> deduplicates physical object!
      const a2 = await registerMediaAsset(db, cm2, storage, {
        bytes: samplePng,
        declaredMimeType: 'image/png',
        filename: 'brand-b.png',
        envPrefix: 'development',
        altText: 'User B private alt text',
      });
      expect(a2.deduplicated).toBe(true);
      expect(a2.id).not.toBe(a1.id);
      expect(a2.mediaObjectId).toBe(a1.mediaObjectId);
      expect(a2.objectKey).toBe(a1.objectKey);

      // Upload 3 (identical bytes) in preview -> MUST NOT deduplicate across environments!
      const p1 = await registerMediaAsset(db, cm1, storage, {
        bytes: samplePng,
        declaredMimeType: 'image/png',
        filename: 'brand-preview.png',
        envPrefix: 'preview',
        altText: 'Preview asset',
      });
      expect(p1.deduplicated).toBe(false);
      expect(p1.mediaObjectId).not.toBe(a1.mediaObjectId);

      // Deleting a1 while a2 shares the physical object MUST keep the physical object intact!
      const del1 = await deleteMediaAssetSafely(db, cm1, storage, a1.id);
      expect(del1.physicalObjectDeleted).toBe(false);
      expect((await storage.headObject(a2.objectKey)).exists).toBe(true);

      // Super Administrator holds maintenance media:delete for unreferenced cross-user assets (0008).
      const del2 = await deleteMediaAssetSafely(db, adm, storage, a2.id);
      expect(del2.physicalObjectDeleted).toBe(true);
      expect((await storage.headObject(a2.objectKey)).exists).toBe(false);

      // Preview copy remains completely untouched.
      expect((await storage.headObject(p1.objectKey)).exists).toBe(true);

      // Two-phase staged presigned upload: actor check, valid finalize, staging cleanup.
      const presign = await createPresignedMediaUpload(db, cm1, storage, {
        filename: 'staged.png',
        declaredMimeType: 'image/png',
        declaredByteSize: samplePng.byteLength,
        envPrefix: 'test',
        altText: 'Staged image',
      });
      const [resRow] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, presign.mediaAssetId));
      expect(resRow?.status).toBe('uploading');
      expect(resRow?.stagingObjectKey).toBeTruthy();

      await storage.putObject({
        objectKey: resRow!.stagingObjectKey!,
        bytes: samplePng,
        contentType: 'image/png',
        cacheControl: 'private, no-store',
      });

      // Another user MUST NOT finalize cm1's reservation.
      await expect(
        finalizePresignedMediaUpload(db, cm2, storage, presign.mediaAssetId),
      ).rejects.toThrow(/initiating user/i);

      const finalized = await finalizePresignedMediaUpload(db, cm1, storage, presign.mediaAssetId);
      expect(finalized.id).toBe(presign.mediaAssetId);
      // Staging object must be cleaned up.
      expect((await storage.headObject(resRow!.stagingObjectKey!)).exists).toBe(false);
      // Canonical object must exist.
      expect((await storage.headObject(finalized.objectKey)).exists).toBe(true);

      // Negative staged test: spoofed SVG bytes uploaded under image/png reservation -> quarantined & deleted.
      const badPresign = await createPresignedMediaUpload(db, cm1, storage, {
        filename: 'spoof.png',
        declaredMimeType: 'image/png',
        declaredByteSize: 64,
        envPrefix: 'test',
      });
      const [badRow] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, badPresign.mediaAssetId));
      await storage.putObject({
        objectKey: badRow!.stagingObjectKey!,
        bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        contentType: 'image/png',
        cacheControl: 'private, no-store',
      });
      await expect(
        finalizePresignedMediaUpload(db, cm1, storage, badPresign.mediaAssetId),
      ).rejects.toThrow(/signature/i);
      const [afterBad] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, badPresign.mediaAssetId));
      expect(afterBad?.status).toBe('quarantined');
      expect((await storage.headObject(badRow!.stagingObjectKey!)).exists).toBe(false);

      // Verify mediaObjects count matches remaining ready physical objects (preview + test).
      const objs = await db.select().from(mediaObjects);
      expect(objs.length).toBe(2);

      // Idempotent finalization replay returns existing ready asset without duplicating.
      const replayed = await finalizePresignedMediaUpload(db, cm1, storage, presign.mediaAssetId);
      expect(replayed.id).toBe(finalized.id);
      expect(replayed.objectKey).toBe(finalized.objectKey);
      expect((await db.select().from(mediaObjects)).length).toBe(2);

      // Concurrent identical uploads -> 1 physical object, 2 independent logical assets.
      const dupBuf = await sharp({
        create: { width: 90, height: 90, channels: 3, background: { r: 11, g: 46, b: 30 } },
      })
        .png()
        .toBuffer();
      const [c1, c2] = await Promise.all([
        registerMediaAsset(db, cm1, storage, {
          bytes: dupBuf,
          declaredMimeType: 'image/png',
          filename: 'race-1.png',
          envPrefix: 'test',
          altText: 'Race One',
        }),
        registerMediaAsset(db, cm2, storage, {
          bytes: dupBuf,
          declaredMimeType: 'image/png',
          filename: 'race-2.png',
          envPrefix: 'test',
          altText: 'Race Two',
        }),
      ]);
      expect(c1.id).not.toBe(c2.id);
      expect(c1.mediaObjectId).toBe(c2.mediaObjectId);
      expect(c1.objectKey).toBe(c2.objectKey);

      // ETag IfMatch mismatch (simulated overwrite between HEAD and GET) -> quarantined & 409.
      const toctouPresign = await createPresignedMediaUpload(db, cm1, storage, {
        filename: 'toctou.png',
        declaredMimeType: 'image/png',
        declaredByteSize: dupBuf.byteLength,
        envPrefix: 'test',
      });
      const [toctouRow] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, toctouPresign.mediaAssetId));
      await storage.putObject({
        objectKey: toctouRow!.stagingObjectKey!,
        bytes: dupBuf,
        contentType: 'image/png',
        cacheControl: 'private, no-store',
      });
      const origGet = storage.getObject.bind(storage);
      storage.getObject = async (key, opts) => {
        if (key === toctouRow!.stagingObjectKey && opts?.ifMatch) {
          return origGet(key, { ifMatch: '0'.repeat(32) });
        }
        return origGet(key, opts);
      };
      await expect(
        finalizePresignedMediaUpload(db, cm1, storage, toctouPresign.mediaAssetId),
      ).rejects.toThrow(/changed/i);
      storage.getObject = origGet;
      const [afterToctou] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, toctouPresign.mediaAssetId));
      expect(afterToctou?.status).toBe('quarantined');

      // Permission revocation between reservation & finalization MUST block finalize.
      const revPresign = await createPresignedMediaUpload(db, cm2, storage, {
        filename: 'revoked.png',
        declaredMimeType: 'image/png',
        declaredByteSize: dupBuf.byteLength,
        envPrefix: 'test',
      });
      await db.insert(schema.userPermissions).values({
        userId: cm2.userId,
        permissionKey: 'media:upload',
        effect: 'deny',
        reason: 'Test revocation before finalize',
      });
      await expect(
        finalizePresignedMediaUpload(db, cm2, storage, revPresign.mediaAssetId),
      ).rejects.toThrow(/permission/i);

      // Per-user active reservation cap (max 10 simultaneous uploading rows) under CONCURRENT requests!
      const racePresigns = await Promise.allSettled(
        Array.from({ length: 12 }, (_, i) =>
          createPresignedMediaUpload(db, cm1, storage, {
            filename: `cap-${i}.png`,
            declaredMimeType: 'image/png',
            declaredByteSize: dupBuf.byteLength,
            envPrefix: 'test',
          }),
        ),
      );
      const fulfilled = racePresigns.filter((r) => r.status === 'fulfilled');
      const rejected = racePresigns.filter((r) => r.status === 'rejected');
      expect(fulfilled.length).toBe(10);
      expect(rejected.length).toBe(2);

      // Stale FINALIZING recovery: interrupted claim older than 2 minutes MUST be reclaimable safely.
      const staleId = (fulfilled[0] as PromiseFulfilledResult<{ mediaAssetId: string }>).value
        .mediaAssetId;
      const [staleRow] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, staleId));
      await storage.putObject({
        objectKey: staleRow!.stagingObjectKey!,
        bytes: dupBuf,
        contentType: 'image/png',
        cacheControl: 'private, no-store',
      });
      await db
        .update(mediaAssets)
        .set({
          lastErrorCode: 'FINALIZING',
          updatedAt: new Date(Date.now() - 3 * 60 * 1000),
        })
        .where(eq(mediaAssets.id, staleId));
      const recovered = await finalizePresignedMediaUpload(db, cm1, storage, staleId);
      expect(recovered.id).toBe(staleId);
      expect((await storage.headObject(staleRow!.stagingObjectKey!)).exists).toBe(false);

      // Slow-worker fencing test: Worker A stalls during getObject while claim becomes stale;
      // Worker B reclaims and finalizes cleanly; Worker A resumes and MUST be fenced out
      // (cannot overwrite Worker B's ready row, clear claim, quarantine, or delete Worker B's object).
      const fenceId = (fulfilled[1] as PromiseFulfilledResult<{ mediaAssetId: string }>).value
        .mediaAssetId;
      const [fenceRow] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, fenceId));
      await storage.putObject({
        objectKey: fenceRow!.stagingObjectKey!,
        bytes: dupBuf,
        contentType: 'image/png',
        cacheControl: 'private, no-store',
      });

      let releaseSlowWorker!: () => void;
      const slowGate = new Promise<void>((resolve) => {
        releaseSlowWorker = resolve;
      });
      let slowWorkerPaused!: () => void;
      const slowPausedPromise = new Promise<void>((resolve) => {
        slowWorkerPaused = resolve;
      });
      let interceptedOnce = false;
      const prevGet = storage.getObject.bind(storage);
      storage.getObject = async (key, opts) => {
        if (key === fenceRow!.stagingObjectKey && !interceptedOnce) {
          interceptedOnce = true;
          slowWorkerPaused();
          await slowGate;
        }
        return prevGet(key, opts);
      };

      const workerAPromise = finalizePresignedMediaUpload(db, cm1, storage, fenceId);
      await slowPausedPromise;

      // Age Worker A's claim past 2 minutes so Worker B can reclaim it.
      await db
        .update(mediaAssets)
        .set({ updatedAt: new Date(Date.now() - 3 * 60 * 1000) })
        .where(eq(mediaAssets.id, fenceId));

      const workerBResult = await finalizePresignedMediaUpload(db, cm1, storage, fenceId);
      expect(workerBResult.id).toBe(fenceId);

      // Resume slow Worker A — it MUST fail safely without corrupting Worker B's committed state.
      releaseSlowWorker();
      await expect(workerAPromise).rejects.toThrow();
      storage.getObject = prevGet;

      const [finalFenceRow] = await db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, fenceId));
      expect(finalFenceRow?.status).toBe('ready');
      expect(finalFenceRow?.objectKey).toBe(workerBResult.objectKey);
      expect(finalFenceRow?.mediaObjectId).toBe(workerBResult.mediaObjectId);
      expect(finalFenceRow?.lastErrorCode).toBeNull();
      expect((await storage.headObject(workerBResult.objectKey)).exists).toBe(true);
    } finally {
      await client.close();
    }
  });
});
