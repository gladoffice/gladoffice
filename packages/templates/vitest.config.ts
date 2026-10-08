import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'

// the integration tests drive the editor's store (a Svelte runes module) and mount the
// gallery component (Svelte's browser runtime, jsdom)
export default defineConfig({
  plugins: [svelte(), svelteTesting()],
  resolve: { conditions: ['browser'] },
})
