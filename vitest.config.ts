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
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    clearMocks: true,
  },
  resolve: {
    alias: {
      '@arovyannt/contracts': path.resolve(import.meta.dirname, 'packages/contracts/src/index.ts'),
      '@arovyannt/utils': path.resolve(import.meta.dirname, 'packages/utils/src/index.ts'),
      '@arovyannt/ui': path.resolve(import.meta.dirname, 'packages/ui/src/index.ts'),
    },
  },
});
