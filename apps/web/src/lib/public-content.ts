import 'server-only';
import { unstable_cache } from 'next/cache';
import { buildContentCacheTags, type ContentType } from '@arovyannt/contracts';
import {
  assertPublicReaderEnvironmentMatch,
  createPublicReaderDb,
  getPublishedContentBySlug,
  listPublishedContentByType,
  listPublishedMedia,
  type PublicReaderHandle,
  type PublishedContentRecord,
  type PublishedMediaRecord,
} from '@arovyannt/db/public-reader';

/**
 * Dedicated read-only public content consumer (`apps/web`, D-40, D-42).
 * - Uses ONLY `PUBLIC_CONTENT_DATABASE_URL` (`arovyannt_public_reader*`).
 * - NEVER reads or falls back to `DATABASE_URL` or `DATABASE_MIGRATION_URL`.
 * - Verifies environment marker via `public.get_db_env_marker()` on handle init.
 * - Uses Next.js `unstable_cache` with bounded tags and 120s revalidation target
 *   (engineering freshness target, NOT a contractual SLA).
 */

const globalForPublicReader = globalThis as typeof globalThis & {
  __arovyanntPublicReader?: PublicReaderHandle;
  __arovyanntPublicReaderVerifiedFor?: string;
};

export function isPublicContentConfigured(): boolean {
  return Boolean(process.env.PUBLIC_CONTENT_DATABASE_URL?.trim());
}

async function getVerifiedReader(): Promise<PublicReaderHandle> {
  const appEnv = process.env.APP_ENV ?? 'development';
  const expectedMarker = process.env.EXPECTED_DB_ENV_MARKER ?? appEnv;

  if (!globalForPublicReader.__arovyanntPublicReader) {
    globalForPublicReader.__arovyanntPublicReader = createPublicReaderDb(
      process.env.PUBLIC_CONTENT_DATABASE_URL,
      { appEnv },
    );
  }
  const reader = globalForPublicReader.__arovyanntPublicReader;

  if (globalForPublicReader.__arovyanntPublicReaderVerifiedFor !== expectedMarker) {
    await assertPublicReaderEnvironmentMatch(reader, expectedMarker);
    globalForPublicReader.__arovyanntPublicReaderVerifiedFor = expectedMarker;
  }

  return reader;
}

export async function fetchPublishedContentCached(
  contentType: ContentType,
  slug: string,
): Promise<PublishedContentRecord | null> {
  if (!isPublicContentConfigured()) return null;
  const normalizedSlug = slug.trim().toLowerCase();
  const tags = buildContentCacheTags(contentType, normalizedSlug);
  const cachedFn = unstable_cache(
    async () => {
      const reader = await getVerifiedReader();
      return getPublishedContentBySlug(reader, contentType, normalizedSlug);
    },
    ['cms-content', contentType, normalizedSlug],
    { revalidate: 120, tags },
  );
  return cachedFn();
}

export async function fetchPublishedContentListCached(
  contentType: ContentType,
): Promise<PublishedContentRecord[]> {
  if (!isPublicContentConfigured()) return [];
  const tags = buildContentCacheTags(contentType, 'list');
  const cachedFn = unstable_cache(
    async () => {
      const reader = await getVerifiedReader();
      return listPublishedContentByType(reader, contentType);
    },
    ['cms-list', contentType],
    { revalidate: 120, tags },
  );
  return cachedFn();
}

export async function fetchPublishedMediaCached(): Promise<PublishedMediaRecord[]> {
  if (!isPublicContentConfigured()) return [];
  const cachedFn = unstable_cache(
    async () => {
      const reader = await getVerifiedReader();
      return listPublishedMedia(reader);
    },
    ['cms-media-list'],
    { revalidate: 120, tags: ['cms:media'] },
  );
  return cachedFn();
}
