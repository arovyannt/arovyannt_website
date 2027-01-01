import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  oxc: {
    jsx: {
      runtime: 'automatic',
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/integration/**/*.test.{ts,tsx}'],
    clearMocks: true,
    testTimeout: 30_000,
  },
  resolve: {
    alias: {
      '@arovyannt/contracts': path.resolve(import.meta.dirname, 'packages/contracts/src/index.ts'),
      '@arovyannt/utils': path.resolve(import.meta.dirname, 'packages/utils/src/index.ts'),
      '@arovyannt/ui': path.resolve(import.meta.dirname, 'packages/ui/src/index.ts'),
      '@arovyannt/db/schema': path.resolve(import.meta.dirname, 'packages/db/src/schema/index.ts'),
      '@arovyannt/db/env': path.resolve(import.meta.dirname, 'packages/db/src/env.ts'),
      '@arovyannt/db/client': path.resolve(import.meta.dirname, 'packages/db/src/client.ts'),
      '@arovyannt/db/seed': path.resolve(import.meta.dirname, 'packages/db/src/seed.ts'),
      '@arovyannt/db/public-reader': path.resolve(
        import.meta.dirname,
        'packages/db/src/public-reader.ts',
      ),
      '@arovyannt/db': path.resolve(import.meta.dirname, 'packages/db/src/index.ts'),
      '@arovyannt/auth/crypto': path.resolve(import.meta.dirname, 'packages/auth/src/crypto.ts'),
      '@arovyannt/auth/rbac': path.resolve(import.meta.dirname, 'packages/auth/src/rbac.ts'),
      '@arovyannt/auth/governance': path.resolve(
        import.meta.dirname,
        'packages/auth/src/governance.ts',
      ),
      '@arovyannt/auth/audit': path.resolve(import.meta.dirname, 'packages/auth/src/audit.ts'),
      '@arovyannt/auth/notifications': path.resolve(
        import.meta.dirname,
        'packages/auth/src/notifications.ts',
      ),
      '@arovyannt/auth/rate-limit': path.resolve(
        import.meta.dirname,
        'packages/auth/src/rate-limit.ts',
      ),
      '@arovyannt/auth/auth': path.resolve(import.meta.dirname, 'packages/auth/src/auth.ts'),
      '@arovyannt/auth/session': path.resolve(import.meta.dirname, 'packages/auth/src/session.ts'),
      '@arovyannt/auth/email': path.resolve(import.meta.dirname, 'packages/auth/src/email.ts'),
      '@arovyannt/auth': path.resolve(import.meta.dirname, 'packages/auth/src/index.ts'),
      'server-only': path.resolve(import.meta.dirname, 'tests/mocks/server-only.ts'),
    },
  },
});
