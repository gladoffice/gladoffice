import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // component tests run the same React Compiler output as the app
  plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } })],
  test: {
    environment: 'jsdom',
  },
})

