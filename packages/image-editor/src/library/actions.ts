// SPDX-License-Identifier: Apache-2.0
// Insert from image library (docs/spec/image-editor.md, Image library): the library
// browser, then the chosen picture as a new layer. Loaded on first use with the browser.
import { decode } from '../codec'
import { fitInto } from '../pixels'
import type { ToolContext } from '../tools/context'
import type { LibraryPick } from './source'

/**
 * The browser and the gallery frame it sits in, a chunk of their own: the editor's first open
 * lists only this module's chunk for preloading, never the frame's (the first-open cap)
 */
const browser = async () => (await import('./LibraryBrowser.svelte')).default

/**
 * Insert from image library: the chosen picture as a new layer named after it, centred and
 * scaled down to fit as Add picture as layer does, active, with the Move tool chosen. One
 * undo step.
 */
export async function insertFromLibrary(ctx: ToolContext): Promise<void> {
  ctx.dialog(
    await browser(),
    {
      command: 'libraryInsert',
      onChoose: ({ url, title }: LibraryPick) =>
        ctx.enqueue(async () => {
          ctx.hold('library')
          try {
            const { pixels } = await decode(url)
            ctx.doc.addLayer(fitInto(pixels, ctx.doc.width, ctx.doc.height), title, 'libraryInsert')
            ctx.chooseTool?.('move')
          } finally {
            ctx.release('library')
          }
        }),
    },
    { modal: true },
  )
}
