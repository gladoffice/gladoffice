import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

// React Compiler (automatic memoization) on our own source only: the template catalog is
// thousands of data modules with no components, and compiling them only slows builds and tests.
const preset = reactCompilerPreset()
const compiler = {
  ...preset,
  rolldown: {
    ...preset.rolldown,
    filter: {
      ...preset.rolldown?.filter,
      id: { exclude: [/node_modules/, /packages\/templates\//] },
    },
  },
}

export default defineConfig({
  plugins: [react(), babel({ presets: [compiler] }), tailwindcss()],
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 1500,
  },
})
