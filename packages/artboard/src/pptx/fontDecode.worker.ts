// SPDX-License-Identifier: Apache-2.0
// Decodes a deck's embedded fonts off the page (docs/spec/pptx-embedded-fonts.md).
import { decodeEmbeddedFonts, type EmbeddedFont } from '@gladoffice/pptx-artboard/embedded-fonts'

const scope = self as unknown as Worker
scope.addEventListener('message', (event: MessageEvent<EmbeddedFont[]>) => {
  const fonts = decodeEmbeddedFonts(event.data)
  scope.postMessage(
    fonts,
    fonts.map((font) => font.bytes.buffer as ArrayBuffer),
  )
})
