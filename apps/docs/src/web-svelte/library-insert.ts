// SPDX-License-Identifier: Apache-2.0
/**
 * Insert › Picture's Image library and SVG library (docs/spec/docs-insert-ui.md, Picture;
 * libraries.md, 5): the item the shell's library sends this document. A picture is
 * inserted as an uploaded image is; an SVG asset as an SVG picture over its PNG fallback
 * (SVG pictures). Loaded on the first insert, never in Docs' first open.
 */
import type { Editor } from '@tiptap/core'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { TextSelection } from '@tiptap/pm/state'
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  insertImageFromDataUrl,
  insertSvgPicture,
} from '@gladoffice/docs-core/editor/image-actions'
import type { SvgRasterizer } from '@gladoffice/docs-core/editor/svg-picture'
import { t } from '@gladoffice/docs-core/i18n/locale'

/**
 * The mount's `insertLibraryItem`: into the editor `current` gives (none once the tab is
 * closed) at `at`, its state when the item arrived (taken before this module loaded). A
 * document that cannot take it now (Read Mode, protected) opens the item as a new file
 * instead (`openNew`), never dropping it.
 */
export async function insertInto(
  current: () => Editor | undefined,
  item: LibraryInsertItem,
  at: EditorState | undefined,
  openNew?: (file: OfficeFile) => void,
): Promise<boolean> {
  if (item.library !== 'pictures' && item.library !== 'svg-assets') return false
  const editor = current()
  if (!editor || editor.isDestroyed) return false
  if (!editor.isEditable) {
    openNew?.({ ...item.file, id: crypto.randomUUID() })
    return false
  }
  return insertLibraryItem(editor, item, () => current() === editor, {}, at)
}

/**
 * A collapsed caret at `pos` in `tr`'s document: in a text block as it is; between blocks
 * (a picture was selected, the document's end) in a new empty paragraph there, so the
 * picture goes in as a new block and never replaces a node or a selection.
 */
function caretAt(tr: Transaction, pos: number): Transaction {
  if (tr.doc.resolve(pos).parent.isTextblock)
    return tr.setSelection(TextSelection.create(tr.doc, pos))
  const paragraph = tr.doc.type.schema.nodes.docParagraph
  if (paragraph) tr.insert(pos, paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, paragraph ? pos + 1 : pos))
}

/**
 * Insert a library item at the place it was chosen for: a collapsed position, never a
 * selection range (`at`, the editor's state when the item arrived; now when absent). Text
 * selected meanwhile is never replaced; a document changed meanwhile gets the picture at
 * its end, as a new block after the last one (docs-insert-ui.md, Picture). False when it is
 * none of Docs' or the editor went away.
 */
export async function insertLibraryItem(
  editor: Editor,
  item: LibraryInsertItem,
  isCurrent: () => boolean,
  deps: { rasterize?: SvgRasterizer } = {},
  at: EditorState = editor.state,
): Promise<boolean> {
  if (item.library !== 'pictures' && item.library !== 'svg-assets') return false
  // the document and the collapsed position the picture is for; after each check, the ones
  // this placed (its own empty paragraph is no change by the user)
  let doc = at.doc
  let pos = at.selection.from
  const atChoice = () => {
    if (!isCurrent() || editor.isDestroyed) return false
    const { state } = editor
    const where = state.doc === doc ? pos : state.doc.content.size
    const { selection } = state
    const inText = state.doc.resolve(where).parent.isTextblock
    if (!(inText && selection.empty && selection.from === where))
      editor.view.dispatch(caretAt(state.tr, where))
    doc = editor.state.doc
    pos = editor.state.selection.from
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
