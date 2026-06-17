import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Separate from vite.config.ts: tests don't need the Tailwind plugin, and run
// in jsdom with CSS processing off (component logic only, no real styling).
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    css: false,
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
