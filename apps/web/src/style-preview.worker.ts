// SPDX-License-Identifier: Apache-2.0
// The preview worker (docs/spec/editors.md, Style panel and picker › Live previews):
// stylepick's engine styles pages here, so cards never block the page. The engine is
// the page's own chunk, at the URL the page sends first (style-service.ts), never a
// copy bundled into this worker.
import { serveStylePreviews, type PreviewPort } from '@gladoffice/artboard/style-previews'
import type { EngineMessage } from './style-service'
import type { EngineModule } from './stylepick-entries'

const port = self as unknown as PreviewPort
const engineUrl = new Promise<string>((resolve) => {
  const listener = (event: MessageEvent) => {
    const message = event.data as EngineMessage
    if (message?.type !== 'engine') return
    port.removeEventListener('message', listener)
    resolve(message.url)
  }
  port.addEventListener('message', listener)
})

serveStylePreviews(
  port,
  async () => ((await import(/* @vite-ignore */ await engineUrl)) as EngineModule).engine,
)
