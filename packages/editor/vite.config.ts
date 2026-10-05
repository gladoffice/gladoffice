import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Library build for the npm package. Outputs:
//   dist/index.js          — ESM bundle (react externalized)
//   dist/artboard.css  — complete stylesheet (tokens + utilities + canvas css)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    lib: {
      entry: 'src/publish.ts',
      formats: ['es'],
      fileName: () => 'index.js',
      cssFileName: 'artboard',
    },
    rollupOptions: {
      // every react / react-dom entry point (incl. react-dom/server, used by the HTML export)
      external: /^react(-dom)?(\/.*)?$/,
    },
    cssCodeSplit: false,
    outDir: 'dist',
  },
})
