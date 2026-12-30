// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { buildBlankDocx, parseDocx, setAltChunkHtmlConverter } from '@gladoffice/docx-engine'
import { refreshDataBindings } from '@gladoffice/docs-core/docx-data-binding'
import type { ParseSource, ParseWorkerRequest, ParseWorkerResponse } from './parse-off-thread'

/** Worker entry: parse a .docx off the UI thread and hand the model back. */

type Post = (msg: ParseWorkerResponse, transfer?: Transferable[]) => void

/**
 * The worker's message handler. HTML altChunks convert through the page's HTML
 * import (it needs the DOM): the installed converter sends the chunk's HTML to
 * the page and waits for the docx it returns, so the parse goes on here.
 */
export function createParseWorkerHandler(post: Post): (request: ParseWorkerRequest) => void {
  let nextChunk = 0
  const conversions = new Map<number, (docx: Uint8Array | null) => void>()
  setAltChunkHtmlConverter(
    (html) =>
      new Promise((resolve) => {
        const altChunk = ++nextChunk
        conversions.set(altChunk, resolve)
        post({ altChunk, html })
      }),
  )
  const parse = async (id: number, source: ParseSource, paper: { w: number; h: number }) => {
    try {
      const bytes =
        'blank' in source ? await buildBlankDocx(source.blank) : new Uint8Array(source.bytes)
      const parsed = await parseDocx(bytes, {
        paper,
        documentPass: refreshDataBindings,
      })
      // the model keeps the source bytes for save patching and the embedded font
      // faces: move those buffers back instead of copying them
      const buffers = new Set<ArrayBuffer>([parsed.internal.originalBytes.buffer as ArrayBuffer])
      for (const f of parsed.embeddedFonts ?? []) buffers.add(f.data.buffer as ArrayBuffer)
      post({ id, ok: true, parsed }, [...buffers])
    } catch (err) {
      // the caller retries on the UI thread with the same source
      post({ id, ok: false, error: String(err), source }, 'bytes' in source ? [source.bytes] : [])
    }
  }
  return (request) => {
    if ('altChunk' in request) {
      conversions.get(request.altChunk)?.(request.docx ? new Uint8Array(request.docx) : null)
      conversions.delete(request.altChunk)
      return
    }
    void parse(request.id, request.source, request.paper)
  }
}

if (typeof window === 'undefined') {
  const scope = self as unknown as Worker
  const handle = createParseWorkerHandler((msg, transfer = []) => scope.postMessage(msg, transfer))
  scope.onmessage = (e: MessageEvent<ParseWorkerRequest>) => handle(e.data)
}
