import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { svelteTesting } from '@testing-library/svelte/vite'

export default defineConfig({
  // component tests run the same React Compiler output as the app
  plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } }), svelte(), svelteTesting()],
  test: {
    environment: 'jsdom',
  },
})
