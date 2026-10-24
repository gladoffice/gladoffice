// SPDX-License-Identifier: Apache-2.0
/** The library preview's render Worker: the head, then the whole piece (preview-render.ts). */
import type { MusicDoc } from '@gladoffice/music-core'
import { loadPreviewData } from './data-source'
import { renderParts, type RenderPart } from './preview-render'

export interface PreviewRequest {
  id: number
  doc: MusicDoc
}
export type PreviewReply = ({ id: number } & RenderPart) | { id: number; error: string }

addEventListener('message', async (event: MessageEvent<PreviewRequest>) => {
  const { id, doc } = event.data
  try {
    await loadPreviewData(doc)
    renderParts(doc, (part) =>
      postMessage({ id, ...part } satisfies PreviewReply, {
        transfer: [part.left.buffer, part.right.buffer],
      }),
    )
  } catch (error) {
    postMessage({ id, error: String(error) } satisfies PreviewReply)
  }
})
