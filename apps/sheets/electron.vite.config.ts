// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

export default defineConfig({
  main: {
    // @gladoffice/* workspace packages ship TS source (no build step, no
    // compiled entry point) — externalizing them makes Node's ESM loader try
    // to resolve their relative imports at runtime and fail. Bundle those;
    // externalize everything else (Electron, zod, node builtins).
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          '@gladoffice/ai-provider',
          '@gladoffice/agent-core',
          '@gladoffice/ai-search',
          '@gladoffice/docx-engine',
          '@gladoffice/file-parse',
          '@gladoffice/electron-utils',
          '@gladoffice/i18n',
          '@gladoffice/pptx-render',
          '@gladoffice/xlsx-gateway',
        ],
      }),
    ],
  },
  preload: {
    // Sandboxed preload scripts cannot require arbitrary npm packages at
    // runtime, so the drop-open bridge must be bundled, not externalized.
    plugins: [externalizeDepsPlugin({ exclude: ['@gladoffice/electron-utils'] })],
  },
  renderer: {
    plugins: [react()],
  },
})
