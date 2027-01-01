import 'server-only';
import {
  InMemoryMediaStorageAdapter,
  S3CompatibleMediaStorageAdapter,
  type MediaStorageAdapter,
} from '@arovyannt/auth';
import { getServerEnv } from '@arovyannt/db';

const globalForMedia = globalThis as typeof globalThis & {
  __arovyanntMemoryMediaStorage?: InMemoryMediaStorageAdapter;
  __arovyanntS3MediaStorage?: S3CompatibleMediaStorageAdapter;
  __arovyanntS3ConfigKey?: string;
};

export interface MediaStorageStatus {
  driver: 'memory' | 'r2' | 's3';
  isSimulated: boolean;
  supportsPresignedUpload: boolean;
  notice: string;
}

/**
 * Provider-independent Media Storage accessor (D-33, D-41).
 * - When `MEDIA_STORAGE_DRIVER=r2` or `s3`, validates config strictly and FAILS CLOSED
 *   (NEVER silently falls back to simulated in-memory storage).
 * - Uses `InMemoryMediaStorageAdapter` strictly for isolated local tests or unconfigured local dev.
 */
export function getMediaStorage(): {
  adapter: MediaStorageAdapter;
  presigner?: S3CompatibleMediaStorageAdapter;
  status: MediaStorageStatus;
} {
  const env = getServerEnv();
  const driver = env.MEDIA_STORAGE_DRIVER ?? 'memory';

  if (driver === 'r2') {
    const accountId = env.R2_ACCOUNT_ID?.trim();
    const bucket = env.R2_BUCKET?.trim();
    const endpoint = env.R2_ENDPOINT?.trim();
    const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
    const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();

    if (!accountId || !bucket || !endpoint || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'MEDIA_STORAGE_DRIVER="r2" requires R2_ACCOUNT_ID, R2_BUCKET, R2_ENDPOINT, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY. Refusing to fall back to in-memory storage.',
      );
    }
    const ep = new URL(endpoint);
    if (ep.protocol !== 'https:' || !ep.hostname.endsWith('.r2.cloudflarestorage.com')) {
      throw new Error('R2_ENDPOINT must be a valid HTTPS Cloudflare R2 S3 endpoint.');
    }
    if (!ep.hostname.toLowerCase().startsWith(`${accountId.toLowerCase()}.`)) {
      throw new Error('R2_ENDPOINT hostname does not match the configured R2_ACCOUNT_ID.');
    }

    const configKey = `r2:${bucket}:${ep.origin}`;
    if (
      !globalForMedia.__arovyanntS3MediaStorage ||
      globalForMedia.__arovyanntS3ConfigKey !== configKey
    ) {
      globalForMedia.__arovyanntS3MediaStorage = new S3CompatibleMediaStorageAdapter({
        providerLabel: 'r2',
        bucket,
        endpoint: ep.origin,
        region: 'auto',
        accessKeyId,
        secretAccessKey,
        forcePathStyle: true,
      });
      globalForMedia.__arovyanntS3ConfigKey = configKey;
    }
    return {
      adapter: globalForMedia.__arovyanntS3MediaStorage,
      presigner: globalForMedia.__arovyanntS3MediaStorage,
      status: {
        driver: 'r2',
        isSimulated: false,
        supportsPresignedUpload: true,
        notice: 'Live private Cloudflare R2 storage active (S3-compatible API).',
      },
    };
  }

  if (driver === 's3') {
    const bucket = env.MEDIA_S3_BUCKET?.trim();
    const endpoint = env.MEDIA_S3_ENDPOINT?.trim();
    const region = env.MEDIA_S3_REGION?.trim() || 'auto';
    const accessKeyId = env.MEDIA_S3_ACCESS_KEY_ID?.trim();
    const secretAccessKey = env.MEDIA_S3_SECRET_ACCESS_KEY?.trim();

    if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) {
      throw new Error(
        'MEDIA_STORAGE_DRIVER="s3" requires MEDIA_S3_BUCKET, MEDIA_S3_ENDPOINT, MEDIA_S3_ACCESS_KEY_ID, and MEDIA_S3_SECRET_ACCESS_KEY. Refusing to fall back to in-memory storage.',
      );
    }
    const configKey = `s3:${bucket}:${endpoint}`;
    if (
      !globalForMedia.__arovyanntS3MediaStorage ||
      globalForMedia.__arovyanntS3ConfigKey !== configKey
    ) {
      globalForMedia.__arovyanntS3MediaStorage = new S3CompatibleMediaStorageAdapter({
        providerLabel: 's3',
        bucket,
        endpoint,
        region,
        accessKeyId,
        secretAccessKey,
        forcePathStyle: true,
      });
      globalForMedia.__arovyanntS3ConfigKey = configKey;
    }
    return {
      adapter: globalForMedia.__arovyanntS3MediaStorage,
      presigner: globalForMedia.__arovyanntS3MediaStorage,
      status: {
        driver: 's3',
        isSimulated: false,
        supportsPresignedUpload: true,
        notice: 'Live private S3-compatible object storage active.',
      },
    };
  }

  if (env.APP_ENV === 'production') {
    throw new Error('In-memory media storage is forbidden in production.');
  }

  if (!globalForMedia.__arovyanntMemoryMediaStorage) {
    globalForMedia.__arovyanntMemoryMediaStorage = new InMemoryMediaStorageAdapter();
  }

  return {
    adapter: globalForMedia.__arovyanntMemoryMediaStorage,
    status: {
      driver: 'memory',
      isSimulated: true,
      supportsPresignedUpload: false,
      notice:
        'Simulated in-memory storage adapter active (test/local only). Uploaded binaries do not persist across server restarts.',
    },
  };
}
