// SPDX-License-Identifier: Apache-2.0
// Insert from picture library and Open from picture library (docs/spec/image-editor.md,
// Picture library): the library browser, then the chosen picture as a new layer or as a new
// picture document. Loaded on first use with the browser.
import type { OfficeFile } from '@gladoffice/platform'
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
 * Insert from picture library: the chosen picture as a new layer named after it, centred and
 * scaled down to fit as Add picture as layer does, active, with the Move tool chosen. One
 * undo step.
 */
export async function insertFromLibrary(ctx: ToolContext): Promise<void> {
  ctx.dialog(
    await browser(),
    {
      command: 'libraryInsert',
      onChoose: async ({ url, title }: LibraryPick) => {
        ctx.busy = true
        try {
          const { pixels } = await decode(url)
          ctx.doc.addLayer(fitInto(pixels, ctx.doc.width, ctx.doc.height), title, 'libraryInsert')
          ctx.chooseTool?.('move')
        } finally {
          ctx.busy = false
        }
      },
    },
    { modal: true },
  )
}

/**
 * Open from picture library: the browser in `open` (the editor's dialog), then the chosen
 * picture's file handed to `openFile` (a new picture document in a new tab, at its own size,
 * or the new tab's own image: `#/new/image?library`).
 */
export async function openFromLibrary(
  open: ToolContext['dialog'],
  openFile: (file: OfficeFile) => void | Promise<void>,
): Promise<void> {
  open(
    await browser(),
    {
      command: 'libraryOpen',
      onChoose: async ({ name, url }: LibraryPick) => {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
        const blob = await response.blob()
        await openFile({
          id: crypto.randomUUID(),
          name,
          bytes: new Uint8Array(await blob.arrayBuffer()),
          mimeType: blob.type || 'image/webp',
          lastModified: Date.now(),
        })
      },
    },
    { modal: true },
  )
}
