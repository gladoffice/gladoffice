// SPDX-License-Identifier: Apache-2.0
// Save As with options (docs/spec/image-editor.md, Full picture editor → Formats, Save
// options): the Quality card in the middle of the canvas, with the file size the options make.
// Loaded with the card on the first Save As that shows it, never in the editor's first open.
import type { SaveType } from '../codec'
import type { PictureDoc } from '../doc'
import type { OpenDialog } from '../tools/context'
import Quality from './Quality.svelte'
import type { SaveOptions } from './save-options'

/** the options chosen on the card for a Save As in `type`, from `start`; null on Cancel */
export async function askOptions(
  openDialog: OpenDialog,
  doc: PictureDoc,
  type: SaveType,
  start: SaveOptions,
  codec: () => Promise<typeof import('../codec')>,
  onProgress?: () => void,
): Promise<SaveOptions | null> {
  // the shell's capture waits for an answer: the card keeps it alive
  const alive = setInterval(() => onProgress?.(), 20_000)
  try {
    return await new Promise<SaveOptions | null>((done) =>
      openDialog(
        Quality,
        {
          type,
          start,
          frames: doc.layers.filter((l) => !l.kind && l.visible).length,
          timed: doc.layers.some((l) => l.delay !== undefined),
          measure: async (o: SaveOptions) =>
            (await (await codec()).encodeLayers(doc.layers, doc.width, doc.height, type, o)).size,
          done,
        },
        { centred: true },
      ),
    )
  } finally {
    clearInterval(alive)
  }
}
