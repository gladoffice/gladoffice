// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** bidi-js has no types (pptx-render sources are compiled into this project via the workspace source export; its bundled d.ts does not come along) */
declare module 'bidi-js' {
  interface BidiApi {
    getEmbeddingLevels(
      text: string,
      explicitDirection?: 'ltr' | 'rtl',
    ): { levels: Uint8Array; paragraphs: Array<{ start: number; end: number; level: number }> }
  }
  export default function bidiFactory(): BidiApi
}

/** a stylesheet's text, for a piece that puts it in its document itself (menu-bar-styles.ts) */
declare module '*.css?inline' {
  const css: string
  export default css
}

/** Vite's lazy glob import (the command search's dictionaries and aliases) */
interface ImportMeta {
  glob<T>(pattern: string | string[]): Record<string, () => Promise<T>>
}
