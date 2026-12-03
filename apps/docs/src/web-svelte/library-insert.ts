// SPDX-License-Identifier: Apache-2.0
/**
 * Insert › Picture's Image library and SVG library (docs/spec/docs-insert-ui.md, Picture;
 * libraries.md, 5): the item the shell's library sends this document. A picture is
 * inserted as an uploaded image is; an SVG asset as an SVG picture over its PNG fallback
 * (SVG pictures). Loaded on the first insert, never in Docs' first open.
 */
import type { Editor } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import type { LibraryInsertItem } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  insertImageFromDataUrl,
  insertSvgPicture,
} from '@gladoffice/docs-core/editor/image-actions'
import type { SvgRasterizer } from '@gladoffice/docs-core/editor/svg-picture'
import { t } from '@gladoffice/docs-core/i18n/locale'

/**
 * The mount's `insertLibraryItem`: into the editor `current` gives (none once the tab is
 * closed), while it is still that editor.
 */
export async function insertInto(
  current: () => Editor | undefined,
  item: LibraryInsertItem,
): Promise<boolean> {
  const editor = current()
  if (!editor || editor.isDestroyed) return false
  return insertLibraryItem(editor, item, () => current() === editor)
}

/**
 * Insert a library item where the caret was when it arrived (the choice); false when it is
 * none of Docs' or the editor went away. A caret moved or text selected while the picture was
 * being prepared does not move it, and never has the picture replace that text; when the
 * document itself changed meanwhile, the picture goes at its end (docs-insert-ui.md, Picture).
 */
export async function insertLibraryItem(
  editor: Editor,
  item: LibraryInsertItem,
  isCurrent: () => boolean,
  deps: { rasterize?: SvgRasterizer } = {},
): Promise<boolean> {
  if (item.library !== 'pictures' && item.library !== 'svg-assets') return false
  const chosenIn = editor.state.doc
  const chosenAt = editor.state.selection.getBookmark()
  const atChoice = () => {
    if (!isCurrent() || editor.isDestroyed) return false
    const { state } = editor
    const wanted = state.doc === chosenIn ? chosenAt.resolve(state.doc) : Selection.atEnd(state.doc)
    if (!wanted.eq(state.selection)) editor.view.dispatch(state.tr.setSelection(wanted))
    return true
  }
  const { file } = item
  const name = (item.library === 'pictures' && item.name) || file.name.replace(/\.[^.]+$/, '')
  const label = t('ribbonPictureLabel', { name })
  if (item.library === 'svg-assets')
    return insertSvgPicture(
      editor,
      new TextDecoder().decode(file.bytes),
      label,
      atChoice,
      deps.rasterize,
    )
  return insertImageFromDataUrl(
    editor,
    `data:${file.mimeType};base64,${toBase64(file.bytes)}`,
    label,
    atChoice,
  )
}
