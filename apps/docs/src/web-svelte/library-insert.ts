// SPDX-License-Identifier: Apache-2.0
/**
 * Insert › Picture's Image library and SVG library (docs/spec/docs-insert-ui.md, Picture;
 * libraries.md, 5): the item the shell's library sends this document. A picture is
 * inserted as an uploaded image is; an SVG asset as an SVG picture over its PNG fallback
 * (SVG pictures). All or nothing: the slow work (conversion, size, rasterising) comes
 * first and changes nothing; then one synchronous step checks the document can still take
 * it and places it. Loaded on the first insert, never in Docs' first open.
 */
import type { Editor } from '@tiptap/core'
import type { EditorState, Transaction } from '@tiptap/pm/state'
import { TextSelection } from '@tiptap/pm/state'
import type { LibraryApply, LibraryInsertItem } from '@gladoffice/platform'
import { isPhasedContentPending } from '@gladoffice/docs-core/phased-content'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  placePicture,
  rasterPictureAttrs,
  svgPictureAttrsFor,
} from '@gladoffice/docs-core/editor/image-actions'
import type { SvgRasterizer } from '@gladoffice/docs-core/editor/svg-picture'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { insertHfPicture } from '@gladoffice/docs-core/editor/hf-editor'

/**
 * The mount's `insertLibraryItem`: into the editor `current` gives (none once the tab is
 * closed) at `at`, its state when the item arrived (taken before this module loaded). The
 * step the shell runs while the file is writable, or false when it cannot be made.
 */
export async function insertInto(
  current: () => Editor | undefined,
  item: LibraryInsertItem,
  at: EditorState | undefined,
  strip = false,
): Promise<LibraryApply | false> {
  const editor = current()
  if (!editor || editor.isDestroyed) return false
  return prepareLibraryItem(editor, item, () => current() === editor, { strip }, at)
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
 * its end, as a new block after the last one. Nothing changes before the picture is ready:
 * the answer is the one step that checks the document can take it now and places it
 * (docs-insert-ui.md, Picture), run by the shell while the file is writable; false when it
 * is none of Docs' or the picture cannot be made. The step answers false when the
 * document cannot take it now (closed, Read Mode, still loading its later blocks).
 */
export async function prepareLibraryItem(
  editor: Editor,
  item: LibraryInsertItem,
  isCurrent: () => boolean,
  /** strip: `editor` is an open header or footer strip (docs-shared-agent.md, Pictures) */
  deps: { rasterize?: SvgRasterizer; strip?: boolean } = {},
  at: EditorState = editor.state,
): Promise<LibraryApply | false> {
  if (item.library !== 'pictures' && item.library !== 'svg-assets') return false
  const { file } = item
  const name = (item.library === 'pictures' && item.name) || file.name.replace(/\.[^.]+$/, '')
  const label = t('ribbonPictureLabel', { name })
  // the slow work first: nothing in the document changes while it runs
  let attrs: Record<string, unknown> | null
  try {
    attrs =
      item.library === 'svg-assets'
        ? await svgPictureAttrsFor(new TextDecoder().decode(file.bytes), label, deps.rasterize)
        : await rasterPictureAttrs(`data:${file.mimeType};base64,${toBase64(file.bytes)}`, label)
  } catch {
    attrs = null
  }
  if (!attrs) return false
  const picture = attrs
  // then one synchronous step: still this document, still editable, its blocks all loaded
  // (a stream still adding them filters edits at its tail), then the place and the picture
  return () => {
    if (!isCurrent() || editor.isDestroyed || !editor.isEditable) return false
    if (isPhasedContentPending(editor.view)) return false
    const { state } = editor
    const pos = state.doc === at.doc ? at.selection.from : state.doc.content.size
    editor.view.dispatch(caretAt(state.tr, pos))
    // a strip has no picture blocks: the picture goes in at its caret, an SVG as its PNG form
    if (deps.strip)
      return insertHfPicture(editor, picture.genImage as Parameters<typeof insertHfPicture>[1])
    placePicture(editor, picture)
    return true
  }
}
