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
 * - Uses ONLY `CMS_READER_DATABASE_URL` (`arovyannt_public_reader*`).
 * - NEVER reads or falls back to `DATABASE_URL` or `DATABASE_MIGRATION_URL`.
 * - Verifies environment marker via `public.get_db_env_marker()` on handle init.
 * - Uses Next.js `unstable_cache` with bounded tags and 120s revalidation target
 *   (engineering freshness target, NOT a contractual SLA).
 */

const globalForPublicReader = globalThis as typeof globalThis & {
  __arovyanntPublicReader?: PublicReaderHandle;
  __arovyanntPublicReaderVerifiedFor?: string;
  __arovyanntPublicHealthCache?: { status: 'ok' | 'down'; checkedAtMs: number; key: string };
};

const PUBLIC_HEALTH_CACHE_TTL_MS = 60_000;

export function isPublicContentConfigured(): boolean {
  return Boolean(process.env.CMS_READER_DATABASE_URL?.trim());
}

/**
 * Lightweight environment-aware health probe for `apps/web` (`/api/health`).
 * - Returns `'not_configured'` immediately when `CMS_READER_DATABASE_URL` is absent (zero DB calls).
 * - Reuses the singleton reader pool and briefly caches results (`60s`) so frequent uptime probes
 *   avoid redundant queries and unnecessary scale-to-zero compute wake-ups.
 * - Enforces a bounded timeout (`3s` default) and never exposes DB URLs, markers, or raw errors.
 */
export async function checkPublicReaderReadiness(
  options: { timeoutMs?: number; bypassCache?: boolean } = {},
): Promise<'ok' | 'not_configured' | 'down'> {
  if (!isPublicContentConfigured()) return 'not_configured';

  const appEnv = process.env.APP_ENV ?? 'development';
  const expectedMarker = process.env.EXPECTED_DB_ENV_MARKER ?? appEnv;
  const cacheKey = `${appEnv}:${expectedMarker}`;
  const now = Date.now();
  const cached = globalForPublicReader.__arovyanntPublicHealthCache;
  if (
    !options.bypassCache &&
    cached &&
    cached.key === cacheKey &&
    now - cached.checkedAtMs < PUBLIC_HEALTH_CACHE_TTL_MS
  ) {
    return cached.status;
  }

  const timeoutMs = Math.min(5_000, Math.max(500, options.timeoutMs ?? 3_000));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (!globalForPublicReader.__arovyanntPublicReader) {
      globalForPublicReader.__arovyanntPublicReader = createPublicReaderDb(
        process.env.CMS_READER_DATABASE_URL,
        { appEnv, connectionTimeoutMs: 3_000, queryTimeoutMs: 3_000 },
      );
    }
    const reader = globalForPublicReader.__arovyanntPublicReader;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('health_timeout')), timeoutMs);
    });
    await Promise.race([
      assertPublicReaderEnvironmentMatch(reader, expectedMarker),
      timeoutPromise,
    ]);
    globalForPublicReader.__arovyanntPublicHealthCache = {
      status: 'ok',
      checkedAtMs: now,
      key: cacheKey,
    };
    return 'ok';
  } catch {
    globalForPublicReader.__arovyanntPublicHealthCache = {
      status: 'down',
      checkedAtMs: now,
      key: cacheKey,
    };
    return 'down';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function getVerifiedReader(): Promise<PublicReaderHandle> {
  const appEnv = process.env.APP_ENV ?? 'development';
  const expectedMarker = process.env.EXPECTED_DB_ENV_MARKER ?? appEnv;

  if (!globalForPublicReader.__arovyanntPublicReader) {
    globalForPublicReader.__arovyanntPublicReader = createPublicReaderDb(
      process.env.CMS_READER_DATABASE_URL,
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
