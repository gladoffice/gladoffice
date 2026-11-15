// SPDX-License-Identifier: Apache-2.0
// A large compressed embedded font takes seconds to decode, and the editor frame shares
// the tab's thread: decode in a worker, or on the page where there is none.
import { pptxEmbeddedFonts, type PptxEmbeddedFont as EmbeddedFont } from '../host/capabilities'

async function onPage(files: EmbeddedFont[]): Promise<EmbeddedFont[]> {
  const { decodeEmbeddedFonts } = await pptxEmbeddedFonts()
  return decodeEmbeddedFonts(files)
}

/**
 * The decoder an import takes (`ImportOptions.decodeFonts`); `createWorker` is
 * pptx-artboard's `createFontDecodeWorker`, from the `pptx()` capability.
 */
export function decodeFontsOffPage(createWorker: () => Worker | null) {
  return (files: EmbeddedFont[]): Promise<EmbeddedFont[]> => {
    if (!files.length) return Promise.resolve([])
    const worker = createWorker()
    if (!worker) return onPage(files)
    return new Promise<EmbeddedFont[]>((resolve) => {
      const done = (fonts: Promise<EmbeddedFont[]> | EmbeddedFont[]) => {
        worker.terminate()
        resolve(fonts)
      }
      worker.addEventListener('message', (event: MessageEvent<EmbeddedFont[]>) => done(event.data))
      // a worker that fails decodes on the page instead
      worker.addEventListener('error', () => done(onPage(files)))
      // copied, never transferred: the stored bytes may share the package's buffer
      worker.postMessage(files)
    })
  }
}
