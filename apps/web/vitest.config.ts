import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts: tests don't need the Tailwind plugin, and run
// in jsdom with CSS processing off (component logic only, no real styling).
export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  resolve: { conditions: ['browser'] },
  test: {
    environment: 'jsdom',
    css: false,
    include: ['src/**/*.test.ts'],
    restoreMocks: true,
  },
})
