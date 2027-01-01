import { describe, expect, it } from 'vitest';
import { CmsBodyAstSchema } from '@arovyannt/contracts';
import { resetServerEnvCache, resolveSeedDatabaseUrl } from '@arovyannt/db';
import {
  diffTextLines,
  extractAstLines,
  normalizeCmsBodyAst,
  stripHtmlItalicsAndUnsafeAttrs,
} from '../../apps/admin/src/lib/cms-ast';

describe('M05 Batch C — AST normalization, paste sanitizer, diff & seed CLI fail-closed', () => {
  it('strips italics, strike, H1, disallowed nodes, and unsafe URLs to satisfy CmsBodyAstSchema', () => {
    const dirty = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'No italics',
              marks: [
                { type: 'italic' },
                { type: 'strike' },
                { type: 'bold' },
                { type: 'link', attrs: { href: 'javascript:alert(1)' } },
              ],
            },
            {
              type: 'text',
              text: 'Safe link',
              marks: [{ type: 'link', attrs: { href: 'https://arovyannt.in/services' } }],
            },
          ],
        },
        { type: 'script', content: [{ type: 'text', text: 'xss' }] },
      ],
    };

    const normalized = normalizeCmsBodyAst(dirty);
    expect(() => CmsBodyAstSchema.parse(normalized)).not.toThrow();

    const json = JSON.stringify(normalized);
    expect(json).not.toContain('"type":"italic"');
    expect(json).not.toContain('"type":"strike"');
    expect(json).not.toContain('javascript:');
    expect(json).toContain('"level":2');
    expect(json).toContain('https://arovyannt.in/services');

    const cleanedHtml = stripHtmlItalicsAndUnsafeAttrs(
      '<p style="font-style: italic;" onclick="evil()"><em>Hi</em> <i>there</i><script>bad()</script></p>',
    );
    expect(cleanedHtml).not.toMatch(/<em|<i|font-style\s*:\s*italic|onclick|<script/i);

    const diff = diffTextLines(
      extractAstLines({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Line A' }] }],
      }),
      extractAstLines({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Line B' }] }],
      }),
    );
    expect(diff).toEqual([
      { kind: 'removed', text: 'Line A' },
      { kind: 'added', text: 'Line B' },
    ]);
  });

  it('refuses remote PostgreSQL DATABASE_URL fallback in resolveSeedDatabaseUrl while preserving PGlite', () => {
    resetServerEnvCache();
    expect(() =>
      resolveSeedDatabaseUrl({
        NODE_ENV: 'test',
        APP_ENV: 'development',
        DB_DRIVER: 'pg',
        DATABASE_URL: 'postgresql://runtime:pass@remote.example/neondb',
      }),
    ).toThrow(/DATABASE_MIGRATION_URL is strictly required/);

    resetServerEnvCache();
    const pgTarget = resolveSeedDatabaseUrl({
      NODE_ENV: 'test',
      APP_ENV: 'development',
      DB_DRIVER: 'pg',
      DATABASE_URL: 'postgresql://runtime:pass@remote.example/neondb',
      DATABASE_MIGRATION_URL: 'postgresql://migrator:pass@remote.example/neondb',
    });
    expect(pgTarget).toEqual({
      driver: 'pg',
      migrationUrl: 'postgresql://migrator:pass@remote.example/neondb',
    });

    resetServerEnvCache();
    const pgliteTarget = resolveSeedDatabaseUrl({
      NODE_ENV: 'test',
      APP_ENV: 'test',
      DB_DRIVER: 'pglite',
      PGLITE_DATA_DIR: '.pglite-test-seed',
    });
    expect(pgliteTarget).toEqual({ driver: 'pglite', pgliteDataDir: '.pglite-test-seed' });
    resetServerEnvCache();
  });
});
