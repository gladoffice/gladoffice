import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'

// the integration test drives the editor's store, a Svelte runes module
export default defineConfig({ plugins: [svelte()] })
