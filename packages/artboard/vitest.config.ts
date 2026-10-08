import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  // Svelte's browser runtime: component tests mount (jsdom), the server build cannot
  resolve: { conditions: ['browser'] },
})
