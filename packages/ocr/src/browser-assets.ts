// SPDX-License-Identifier: Apache-2.0
/**
 * tesseract.js files served from our own origin. Imported lazily by the OCR actions so
 * opening an editor never downloads the 4 MB recognition core. Every target browser has
 * WebAssembly SIMD, so one core build is shipped. The language files keep fixed names in a
 * folder named by their content (`pdf/tessdata/<hash>/`, apps/pdf/vite.gladoffice.ts), which
 * the service worker keeps once used; tesseract.js keeps no second copy of its own
 * (docs/spec/architecture.md, Heavy files on use).
 */
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import { platform } from '@gladoffice/platform'
import type { OcrAssets } from './index'

export function browserOcrAssets(): OcrAssets {
  const absolute = (url: string) => new URL(url, document.baseURI).href
  return {
    workerPath: absolute(workerPath),
    corePath: absolute(corePath),
    langPath: absolute(import.meta.env.GLADOFFICE_TESSDATA || 'pdf/tessdata'),
    cacheMethod: 'none',
    ...(platform.app === 'desktop' && {
      large: async (langs) => (await import('./large/client')).openLarge(langs),
    }),
  }
}
