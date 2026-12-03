// SPDX-License-Identifier: Apache-2.0
// Insert from image library (docs/spec/image-editor.md, Image library; libraries.md, 5): the
// picture the shell's image library chose for this tab, as a new layer. Loaded on first use.
import type { OfficeFile } from '@gladoffice/platform'
import { decode } from '../codec'
import { fitInto } from '../pixels'
import type { ToolContext } from '../tools/context'

/**
 * The chosen picture as a new layer named `title`, centred and scaled down to fit as Add
 * picture as layer does, active, with the Move tool chosen. One undo step. All or nothing:
 * the picture is decoded first, then placed in one step; false when it cannot be read (the
 * shell then opens it as a new file and says so, libraries.md, 3).
 */
export async function insertLibraryPicture(
  ctx: ToolContext,
  file: Pick<OfficeFile, 'bytes' | 'mimeType' | 'name'>,
  title: string,
): Promise<boolean> {
  ctx.hold('library')
  try {
    const { pixels } = await decode(
      new File([file.bytes.slice()], file.name, { type: file.mimeType }),
    )
    ctx.doc.addLayer(fitInto(pixels, ctx.doc.width, ctx.doc.height), title, 'libraryInsert')
    ctx.chooseTool?.('move')
    return true
  } catch {
    return false
  } finally {
    ctx.release('library')
  }
}
