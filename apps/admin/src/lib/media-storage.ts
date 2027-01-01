import 'server-only';
import { InMemoryMediaStorageAdapter, type MediaStorageAdapter } from '@arovyannt/auth';
import { getServerEnv } from '@arovyannt/db';

const globalForMedia = globalThis as typeof globalThis & {
  __arovyanntMediaStorage?: InMemoryMediaStorageAdapter;
};

export interface MediaStorageStatus {
  driver: 'memory';
  isSimulated: true;
  r2Configured: boolean;
  notice: string;
}

/**
 * Provider-independent Media Storage accessor (D-33, D-41).
 * Uses `InMemoryMediaStorageAdapter` until Cloudflare R2 buckets and credentials
 * are explicitly authorised and provisioned by the owner.
 */
export function getMediaStorage(): { adapter: MediaStorageAdapter; status: MediaStorageStatus } {
  const env = getServerEnv();
  const r2Configured = Boolean(
    env.MEDIA_STORAGE_DRIVER === 's3' &&
    env.MEDIA_S3_BUCKET &&
    env.MEDIA_S3_ENDPOINT &&
    env.MEDIA_S3_ACCESS_KEY_ID &&
    env.MEDIA_S3_SECRET_ACCESS_KEY,
  );

  if (!globalForMedia.__arovyanntMediaStorage) {
    globalForMedia.__arovyanntMediaStorage = new InMemoryMediaStorageAdapter();
  }

  return {
    adapter: globalForMedia.__arovyanntMediaStorage,
    status: {
      driver: 'memory',
      isSimulated: true,
      r2Configured,
      notice: r2Configured
        ? 'Cloudflare R2 variables detected; live S3/R2 driver remains pending owner provisioning verification.'
        : 'Simulated in-memory storage adapter active. Uploaded binaries do not persist across server restarts until Cloudflare R2 is provisioned.',
    },
  };
}
