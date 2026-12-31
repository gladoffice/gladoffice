// SPDX-License-Identifier: Apache-2.0
// Save As with options (docs/spec/image-editor.md, Full image editor → Formats, Save options):
// the card (Quality.svelte, whose chunk this joins: nothing else imports it) asked by the tab's
// save (shell.svelte.ts), loaded on the first such Save As, never in the first open. Apart from
// save-options.ts, which the format workers read too.
import type { SaveType } from '../codec'
import type { PictureDoc } from '../doc'
import { dialogAnswer, type OpenDialog } from '../tools/context'
import Quality from './Quality.svelte'
import { optionsFor, type SaveOptions } from './save-options'

/**
 * The card with the file size the options make; null on Cancel, and when `signal` aborts or
 * the editor replaces the request (a second Save As, another dialog: Busy). Without an editor,
 * the options it would start at.
 */
export async function askOptions(
  editor: { openDialog: OpenDialog } | undefined,
  chosen: ReadonlyMap<SaveType, SaveOptions>,
  doc: PictureDoc,
  type: SaveType,
  codec: () => Promise<typeof import('../codec')>,
  signal: AbortSignal,
  onProgress?: () => void,
): Promise<SaveOptions | null> {
  const start = optionsFor(chosen, doc, type)
  if (!editor) return start
  // the shell's capture waits for an answer: the card keeps it alive
  const alive = setInterval(() => onProgress?.(), 20_000)
  try {
    return await dialogAnswer<SaveOptions>((done, replaced) =>
      editor.openDialog(
        Quality,
        {
          type,
          start,
          frames: doc.layers.filter((l) => !l.kind && l.visible).length,
          timed: doc.layers.some((l) => l.delay !== undefined),
          measure: async (o: SaveOptions) => {
            // a file of 16 bits a channel takes too long to make for its size alone
            const deep = doc.deep && (type === 'image/tiff' || (type === 'image/png' && !o.colors))
            if (deep && (await import('./deep')).deepTables(doc)) return undefined
            const { encodeLayers } = await codec()
            return (await encodeLayers(doc.layers, doc.width, doc.height, type, o)).size
          },
          done,
        },
        { centred: true, replaced, signal },
      ),
    )
  } finally {
    clearInterval(alive)
  }
}
