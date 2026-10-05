import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

// Library build for the npm package. Outputs:
//   dist/index.js          — ESM bundle (react externalized)
//   dist/artboard.css  — complete stylesheet (tokens + utilities + canvas css)
export default defineConfig({
  // React Compiler for the published bundle. Target 18 because embedders may run React 18
  // (see peerDependencies): it then uses the small react-compiler-runtime shim, bundled here.
  plugins: [react(), babel({ presets: [reactCompilerPreset({ target: '18' })] }), tailwindcss()],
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
