import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';
import { zhTwPlugin } from './scripts/generate-zh-tw.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// https://vite.dev/config/
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    zhTwPlugin(),
    // React Compiler: automatic memoization of components and hooks
    react({ babel: { plugins: ['babel-plugin-react-compiler'] } }),
    tailwindcss(),
    VitePWA({
      // The desktop build ships its own files; the service worker is for the web.
      disable: !!process.env.TAURI_ENV_PLATFORM,
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'GladOffice PDF',
        short_name: 'GladOffice PDF',
        description: 'Not just a viewer. The one true editor.',
        theme_color: '#2563eb',
        background_color: '#f1f5f9',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icons/icon-128.png', sizes: '128x128', type: 'image/png' },
          { src: 'icons/icon-256.png', sizes: '256x256', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        file_handlers: [{ action: '.', accept: { 'application/pdf': ['.pdf'] } }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,wasm,ttf,gz}'],
        // The CJK package is fetched and cached by the font loader on first use.
        globIgnores: ['**/fonts/NotoSansSC-Regular.ttf', '**/fonts/NotoSansTC-Regular.ttf', '**/fonts/NotoSansJP-Regular.ttf', '**/fonts/RareHan.ttf'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  // Module workers: the form-script worker lazy-loads QuickJS (code splitting).
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2000 },
  optimizeDeps: { include: ['pkijs', 'asn1js', 'dompurify', 'html2canvas', 'quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync'], exclude: ['@embedpdf/pdfium'] },
});
