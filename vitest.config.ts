import { defineConfig } from 'vitest/config';

const src = new URL('./src', import.meta.url).pathname;

export default defineConfig({
  resolve: { alias: { '@': src } },
  test: {
    // Generates src/locales/zh-TW.json from zh-CN.json (OpenCC) before any test runs.
    globalSetup: ['scripts/generate-zh-tw.mjs'],
    projects: [
      {
        extends: true,
        test: {
          name: 'engine',
          environment: 'node',
          include: ['tests/engine/**/*.test.ts'],
          testTimeout: 30000,
          hookTimeout: 30000,
        },
      },
      {
        extends: true,
        test: {
          name: 'app',
          environment: 'jsdom',
          include: ['tests/app/**/*.test.{ts,tsx}'],
          setupFiles: ['tests/app/setup.ts'],
        },
      },
    ],
  },
});
