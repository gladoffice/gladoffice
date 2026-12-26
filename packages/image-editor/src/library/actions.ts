// SPDX-License-Identifier: Apache-2.0
// Insert from image library (docs/spec/image-editor.md, Image library; libraries.md, 5): the
// picture the shell's image library chose for this tab, as a new layer. Loaded on first use.
import type { LibraryApply, OfficeFile } from '@gladoffice/platform'
import { decode } from '../codec'
import { fitInto } from '../fit-into'
import type { ToolContext } from '../tools/context'

/**
 * The chosen picture, decoded (changing nothing), and the step that adds it as a new layer
 * named `title`, centred and scaled down to fit as Add picture as layer does, active, with
 * the Move tool chosen: one undo step. The shell runs the step only while the file is
 * writable (libraries.md, 3, One write gate). False when the picture cannot be read (the
 * shell then opens it as a new file and says so).
 */
export async function prepareLibraryPicture(
  ctx: ToolContext,
  file: Pick<OfficeFile, 'bytes' | 'mimeType' | 'name'>,
  title: string,
): Promise<LibraryApply | false> {
  ctx.hold('library')
  let pixels: Awaited<ReturnType<typeof decode>>['pixels']
  try {
    ;({ pixels } = await decode(new File([file.bytes.slice()], file.name, { type: file.mimeType })))
  } catch {
    return false
  } finally {
    ctx.release('library')
  }
  // a document command (Busy): at once when nothing is under way, else after what was asked
  // before it, as every edit is
  return () => {
    void ctx.enqueue(() => {
      ctx.doc.addLayer(fitInto(pixels, ctx.doc.width, ctx.doc.height), title, 'libraryInsert')
      ctx.chooseTool?.('move')
    })
    return true
  }
}
