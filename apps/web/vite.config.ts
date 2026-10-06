import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [svelte(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: false,
  },
  // dependencies the editor loads on demand: pre-bundled up front, so the dev server never
  // discovers them mid-session and reloads the page
  optimizeDeps: {
    include: ['fflate', 'jspdf', 'modern-screenshot', 'lucide/dist/esm/iconsAndAliases.mjs'].map(
      (dep) => `@artboard/editor > ${dep}`,
    ),
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
  },
})
