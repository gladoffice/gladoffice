// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from the removed src/main/env.d.ts.
/** bidi-js has no types (pptx-render sources compile into this project via paths aliases; its local shim does not come along) */
declare module 'bidi-js' {
  interface BidiApi {
    getEmbeddingLevels(
      text: string,
      explicitDirection?: 'ltr' | 'rtl',
    ): { levels: Uint8Array; paragraphs: Array<{ start: number; end: number; level: number }> }
  }
  export default function bidiFactory(): BidiApi
}
