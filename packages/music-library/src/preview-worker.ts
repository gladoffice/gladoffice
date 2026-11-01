// SPDX-License-Identifier: Apache-2.0
/** The library preview's render Worker, one for the view's life (preview-render.ts). */
import { loadPreviewData } from './data-source'
import { previewService, type PreviewRequest } from './preview-render'

const handle = previewService(loadPreviewData, (reply, transfer = []) =>
  postMessage(reply, { transfer }),
)
addEventListener('message', (event: MessageEvent<PreviewRequest>) => void handle(event.data))
