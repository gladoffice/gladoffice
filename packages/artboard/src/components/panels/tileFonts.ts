// SPDX-License-Identifier: Apache-2.0
import type { Page } from '../../types'
import { ensureDocumentFonts, fontsSettled } from '../../fonts/loader'

/**
 * The Templates tiles' fonts (docs/spec/editors.md, Canvas performance). Each font a tile
 * declares or receives makes Chromium lay out the whole editor again, so the tiles do not
 * fetch their fonts one by one as they draw: the tiles near the screen wait until the
 * canvas's own fonts are in and the editor is idle, then every face they draw with is
 * declared and loaded in one batch, and only then do they draw (in their real fonts, with
 * no swap). A tile that asks later waits for the next batch.
 */
export function tileFonts({
  afterCanvas,
  load,
}: {
  /** runs `fn` once the canvas is done and the editor is idle */
  afterCanvas: (fn: () => void) => void
  /** declares and loads the faces the pages draw with */
  load: (pages: Page[]) => Promise<void>
}): (page: Page) => Promise<void> {
  let waiting: { page: Page; done: () => void }[] = []
  return (page) =>
    new Promise<void>((done) => {
      waiting.push({ page, done })
      if (waiting.length > 1) return
      afterCanvas(() => {
        const batch = waiting
        waiting = []
        void load(batch.map((w) => w.page))
          .catch(() => undefined)
          .then(() => batch.forEach((w) => w.done()))
      })
    })
}

const idle = (fn: () => void) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 4000 })
  else setTimeout(fn, 200)
}

/** A Templates tile's page: resolves when its fonts are in (see `tileFonts`). */
export const tileFontsReady = tileFonts({
  afterCanvas: (fn) =>
    void Promise.resolve()
      .then(fontsSettled)
      .catch(() => undefined)
      .then(() => idle(fn)),
  load: async (pages) => {
    const { loadTextFonts } = await import('../../keep/measure')
    await Promise.all([ensureDocumentFonts({ pages }), loadTextFonts(pages)])
  },
})
