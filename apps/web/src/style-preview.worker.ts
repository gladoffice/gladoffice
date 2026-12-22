// SPDX-License-Identifier: Apache-2.0
// The preview worker (docs/spec/editors.md, Design panel › Live previews):
// stylepick's engine styles pages here, so cards never block the page. The engine is
// the page's own chunk, at the URL the page sends first with its data folder
// (style-service.ts), never a copy bundled into this worker. The build may share that
// chunk with other modules and export the engine as a namespace in it (moduleWith).
import {
  moduleWith,
  serveStylePreviews,
  type PreviewPort,
} from '@gladoffice/artboard/style-previews'
import type { EngineMessage } from './style-service'
import { fetchData } from './stylepick-data'
import type { EngineModule } from './stylepick-entries'

const port = self as unknown as PreviewPort
const engine = new Promise<EngineMessage>((resolve) => {
  const listener = (event: MessageEvent) => {
    const message = event.data as EngineMessage
    if (message?.type !== 'engine') return
    port.removeEventListener('message', listener)
    resolve(message)
  }
  port.addEventListener('message', listener)
})

serveStylePreviews(port, async () => {
  const { url, data } = await engine
  const chunk = (await import(/* @vite-ignore */ url)) as Record<string, unknown>
  const { createEngine } = moduleWith<EngineModule>(chunk, 'createEngine')
  return createEngine(fetchData(data))
})
