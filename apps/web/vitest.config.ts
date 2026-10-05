import { defineConfig } from 'vitest/config'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'

// Separate from vite.config.ts: tests don't need the Tailwind plugin, and run
// in jsdom with CSS processing off (component logic only, no real styling).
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
  plugins: [react(), babel({ presets: [compiler] })],
  test: {
    environment: 'jsdom',
    css: false,
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
