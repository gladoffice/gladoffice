// SPDX-License-Identifier: MIT
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'
import { defineConfig } from 'vitest/config'
import { translationsPlugin } from './scripts/build-translations.mjs'

// the integration tests drive the editor's store (a Svelte runes module) and mount the
// gallery component (Svelte's browser runtime, jsdom)
export default defineConfig({
  plugins: [translationsPlugin(), svelte(), svelteTesting()],
  resolve: { conditions: ['browser'] },
})
