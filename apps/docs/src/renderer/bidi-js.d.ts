// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
/** bidi-js has no types (pptx-render sources compile into this project via the @gladoffice/ui source export; its local shim does not come along) */
declare module 'bidi-js' {
  interface BidiApi {
    getEmbeddingLevels(
      text: string,
      explicitDirection?: 'ltr' | 'rtl',
    ): { levels: Uint8Array; paragraphs: Array<{ start: number; end: number; level: number }> }
  }
  export default function bidiFactory(): BidiApi
}
