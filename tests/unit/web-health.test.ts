import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockAssertMarker = vi.fn();
const mockCreateReader = vi.fn();

vi.mock('@arovyannt/db/public-reader', () => ({
  createPublicReaderDb: (...args: unknown[]) => mockCreateReader(...args),
  assertPublicReaderEnvironmentMatch: (...args: unknown[]) => mockAssertMarker(...args),
  getPublishedContentBySlug: vi.fn(),
  listPublishedContentByType: vi.fn(),
  listPublishedMedia: vi.fn(),
}));

import { GET } from '../../apps/web/src/app/api/health/route';
import { checkPublicReaderReadiness } from '../../apps/web/src/lib/public-content';

describe('Public Web /api/health environment-aware database probe', () => {
  const globalAny = globalThis as {
    __arovyanntPublicReader?: unknown;
    __arovyanntPublicHealthCache?: unknown;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    delete globalAny.__arovyanntPublicReader;
    delete globalAny.__arovyanntPublicHealthCache;
    delete process.env.CMS_READER_DATABASE_URL;
    process.env.APP_ENV = 'preview';
    process.env.EXPECTED_DB_ENV_MARKER = 'preview';
  });

  it('reports not_configured with HTTP 200 and zero DB calls when CMS_READER_DATABASE_URL is absent', async () => {
    const res = await GET();
    const json = (await res.json()) as {
      status: string;
      checks: { app: string; database: string };
    };
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(json.status).toBe('ok');
    expect(json.checks.database).toBe('not_configured');
    expect(mockCreateReader).not.toHaveBeenCalled();
  });

  it('reports ok with HTTP 200 when configured and marker matches, and caches briefly', async () => {
    process.env.CMS_READER_DATABASE_URL = 'postgresql://reader:secret@host/db?sslmode=verify-full';
    mockCreateReader.mockReturnValue({ query: vi.fn(), close: vi.fn() });
    mockAssertMarker.mockResolvedValueOnce(undefined);

    const r1 = await GET();
    const j1 = (await r1.json()) as { status: string; checks: { database: string } };
    expect(r1.status).toBe(200);
    expect(j1.status).toBe('ok');
    expect(j1.checks.database).toBe('ok');

    // Second call inside 60s TTL reuses cached result without waking DB again
    const r2 = await GET();
    expect(r2.status).toBe(200);
    expect(mockAssertMarker).toHaveBeenCalledTimes(1);
  });

  it('fails safely with HTTP 503 degraded and zero secret/marker leak on DB error or marker mismatch', async () => {
    process.env.CMS_READER_DATABASE_URL =
      'postgresql://reader:SUPER_SECRET_PW@internal-db.local/db?sslmode=verify-full';
    mockCreateReader.mockReturnValue({ query: vi.fn(), close: vi.fn() });
    mockAssertMarker.mockRejectedValueOnce(
      new Error('ENVIRONMENT_MISMATCH: production != preview SUPER_SECRET_PW'),
    );

    const res = await GET();
    const text = await res.text();
    const json = JSON.parse(text) as { status: string; checks: { database: string } };
    expect(res.status).toBe(503);
    expect(json.status).toBe('degraded');
    expect(json.checks.database).toBe('down');
    expect(text).not.toContain('SUPER_SECRET_PW');
    expect(text).not.toContain('internal-db.local');
    expect(text).not.toContain('production');
  });

  it('returns down safely when reader check exceeds timeout', async () => {
    process.env.CMS_READER_DATABASE_URL = 'postgresql://reader:pw@host/db?sslmode=verify-full';
    mockCreateReader.mockReturnValue({ query: vi.fn(), close: vi.fn() });
    mockAssertMarker.mockImplementationOnce(() => new Promise(() => undefined));

    const status = await checkPublicReaderReadiness({ timeoutMs: 500, bypassCache: true });
    expect(status).toBe('down');
  });
});
