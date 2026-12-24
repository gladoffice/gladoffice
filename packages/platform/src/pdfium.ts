// SPDX-License-Identifier: Apache-2.0
// The one PDFium (`@embedpdf/pdfium`) instance of a page, worker or process: the PDF editor,
// the image editor's PDF pages, SVG Vector's import worker and the CLI all load it here, so
// the WebAssembly is fetched and compiled once. It is configured with a wasm source before
// first use: the web passes the build's own URL, Node and tests pass the bytes.
import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'

export type Pdfium = WrappedPdfiumModule

export interface PdfiumSource {
  wasmUrl?: string
  wasmBinary?: ArrayBuffer | Uint8Array
  /** argv[0] for emscripten; the command line pins it so a non-ASCII path cannot abort init. */
  thisProgram?: string
}

let source: PdfiumSource = {}
let promise: Promise<Pdfium> | null = null

export function configurePdfium(opts: PdfiumSource): void {
  source = { ...source, ...opts }
}

/** Give an isolated rendering worker the same WASM source. */
export function pdfiumSource(): PdfiumSource {
  return { ...source }
}

export function getPdfium(): Promise<Pdfium> {
  if (!promise) {
    promise = (async () => {
      const overrides: Record<string, unknown> = {}
      if (source.thisProgram) overrides.thisProgram = source.thisProgram
      if (source.wasmBinary) {
        overrides.wasmBinary =
          source.wasmBinary instanceof Uint8Array
            ? source.wasmBinary.buffer.slice(
                source.wasmBinary.byteOffset,
                source.wasmBinary.byteOffset + source.wasmBinary.byteLength,
              )
            : source.wasmBinary
      } else if (source.wasmUrl) {
        const url = source.wasmUrl
        overrides.locateFile = (file: string) => (file.endsWith('.wasm') ? url : file)
      }
      const m = await init(overrides)
      m.PDFiumExt_Init()
      return m
    })().catch((e: unknown) => {
      // Do not cache failures: a transient network error must not poison the session.
      promise = null
      throw e
    })
  }
  return promise
}
