// SPDX-License-Identifier: Apache-2.0
// The import worker of Import Illustrator or PDF (docs/spec/svg-editor.md, Import of .ai and
// PDF): one file each, terminated when it is done or cancelled (@gladoffice/platform/worker-task),
// so a large file never holds up the editor.
import { vectorDrawings } from './vector-file'
import { loadPdfium } from './vector-pdfium'

export interface VectorRequest {
  bytes: Uint8Array
  name: string
  /** 0-based pages; the first ten when absent */
  pages?: number[]
}

self.onmessage = async (event: MessageEvent<VectorRequest>) => {
  const { bytes, name, pages } = event.data
  try {
    const result = await vectorDrawings(await loadPdfium(), bytes, name, pages)
    // wrapped: an unreadable file's `{ error }` is an answer, not a failed worker
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
