// SPDX-License-Identifier: Apache-2.0
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

// the occasion menu's tests mount its Svelte components (the browser runtime, jsdom)
export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  test: { include: ['tests/**/*.test.ts'], testTimeout: 120_000 },
})
