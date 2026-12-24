// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { MarkdownMetadata } from './markdown-metadata'
import { Model3dPictures } from '@gladoffice/docs-core/model3d/picture'
import { loadModel3dActions } from '../web-svelte/model3d-load'
import { MarkdownKeymap } from './markdown-keymap'
import { untrack } from 'svelte'
import {
  DROPPED_IMAGE_TYPES,
  imageFilesFromDataTransfer,
  insertImageFilesAtCoords,
} from '@gladoffice/docs-core/editor/image-drop'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import { createPasteQueue } from './paste-queue'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { commentAnchors } from '@gladoffice/docs-core/editor/comments'
import { reconcileDeleted, reconcileDeletedNotes } from './review-actions'
import { NodeSelection } from '@tiptap/pm/state'
import type { Slice as PmSlice } from '@tiptap/pm/model'
import { freshDragCopy, noteDrop } from '@gladoffice/docs-core/editor/drag-copy'
import { bindDocsHost } from '@gladoffice/docs-core/host'
import { watchEquations } from './gladoffice-fonts'
import { cancelPhasedContent } from '@gladoffice/docs-core/phased-content'
import { NOBODYS, PHASED_APPEND } from '@gladoffice/docs-core/editor/streaming-tail-guard'
import { COMPARED, type NobodysChange } from '@gladoffice/platform/document-edits'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

/** what this part reads from parts of the controller created after it, read on use */
interface DocumentEditorLate {
  readonly isProtected: boolean
}

/**
 * The controller's main Tiptap editor: its paste, drop and key handling, and the picture
 * picker (document-controller.svelte.ts).
 */
export function createDocumentEditor(
  options: DocumentControllerOptions,
  panels: DocumentPanels,
  st: DocumentState,
  late: DocumentEditorLate,
) {
  const { editorRef, forceRender, dirtyRef, deletedComments, commentsLiveRef, setCommentsDirty } =
    panels
  const { host, t } = st
  const pasting = createPasteQueue(panels, () => host.changed('a paste that is still loading'))
  const editor = new Editor({
    // tiptap's stylesheet ships as apps/docs/src/renderer/tiptap.css (Trusted Types)
    injectCSS: false,
    ...{
      extensions: [
        ...editorExtensions,
        MarkdownMetadata,
        // 3D pictures: stale posters drawn again, a double click turns (docs-model3d.md)
        Model3dPictures.configure({
          draw: true,
          onTurn: (pos) => {
            const owner = editorRef.current
            if (!owner || st.disposed || st.readMode || late.isProtected) return
            void loadModel3dActions().then(({ startTurn }) =>
              startTurn(
                owner,
                pos,
                () => !st.disposed && owner.isEditable && !st.readMode && !late.isProtected,
              ),
            )
          },
        }),
        MarkdownKeymap.configure({
          canEdit: () =>
            !st.disposed &&
            !!editorRef.current?.isEditable &&
            !st.readMode &&
            !late.isProtected &&
            !st.preparedLoading &&
            options.active?.() !== false,
          isCurrent: (current) =>
            current === editorRef.current && !st.disposed && !st.preparedLoading,
        }),
      ],
      content: { type: 'doc', content: [{ type: 'docParagraph' }] },
      editorProps: {
        // Word checks spelling as you type by default; user toggle in Review → Spelling.
        // The effective value includes the large-document spelling override.
        attributes: {
          class: 'doc-page',
          spellcheck: untrack(() => st.spellcheckActive) ? 'true' : 'false',
          // the shell's island runtime leaves picture drops on the page to handleDrop below,
          // which inserts them at the drop point; other files still open in their own tab
          'data-file-drop': DROPPED_IMAGE_TYPES,
        },
        // Word/web HTML cleanup: strip mso comments and <o:p>, unwrap <li><p>x</p></li>
        // (docListItem is an inline container; block-level p would shatter the list)
        transformPastedHTML: (html) => pasting.now()?.transformPastedHTML(html) ?? html,
        // plain-text paste takes the insertion point's formatting like typing
        // (Word Keep Text Only) — the default parser misses storedMarks (r172)
        clipboardTextParser: (text, context, plain, view) =>
          (pasting.now()?.clipboardTextParser(text, context, plain, view) ??
            null) as unknown as PmSlice,
        handleDOMEvents: {
          drop: noteDrop,
          paste: pasting.paste,
        },
        // foreign-HTML paste, by the armed mode: 'source' fills runs that still
        // have no concrete font after the parse (generic-only family chains
        // like `sans-serif`) with the insertion point's font slots (r181);
        // 'merge' formats the whole fragment like typing at the insertion
        // point, keeping emphasis and structure; 'text' passes through — the
        // handlePaste reroute below sends it down the plain-text lane
        transformPasted: (slice, view) =>
          pasting.now()?.transformPasted(slice, view) ?? freshDragCopy(slice, view),
        // image files dragged from the OS (or a browser) land as inline pictures
        // at the drop point, like Word; other drops keep the default handling
        handleDrop: (_view, event) => {
          const ed = editorRef.current
          const files = imageFilesFromDataTransfer(event.dataTransfer)
          if (!ed || files.length === 0) return false
          return insertImageFilesAtCoords(ed, files, { left: event.clientX, top: event.clientY })
        },
        // clipboard images (screenshots/copied images): become inline images; mixed content
        // with HTML still uses default parsing (text in the HTML takes priority)
        handlePaste: (view, event, slice) =>
          pasting.now()?.handlePaste(view, event, slice) ?? false,
      },
      onTransaction: ({ transaction, appendedTransactions }) => {
        pasting.follow([transaction, ...appendedTransactions])
        forceRender()
      },
      onSelectionUpdate: () => forceRender(),
      // typing in the main document takes ribbon routing back from any textbox
      onFocus: () => setActiveSubEditor(null),
      onUpdate: ({ editor: changed, transaction }) => {
        if (transaction.docChanged) {
          const nobodys: NobodysChange | undefined = transaction.getMeta(NOBODYS)
          if (nobodys) host.nobody(nobodys)
          // the tail of a file that still loads changes nothing the file does not hold
          else if (!transaction.getMeta(PHASED_APPEND)) host.changed(COMPARED)
          dirtyRef.current = true
          // Undo or Redo of a comment or note deletion brings the body back with its
          // anchor, or takes it away again
          reconcileDeletedNotes(panels, changed.state.doc)
          if (deletedComments.size) {
            const anchored = new Set(commentAnchors(changed.state.doc).map((a) => a.id))
            const next = reconcileDeleted(commentsLiveRef.current, deletedComments, anchored)
            if (next) {
              panels.setComments(next)
              setCommentsDirty(true)
            }
          }
        }
        forceRender()
      },
    },
    element: document.createElement('div'),
  })

  $effect(() => {
    const dom = editor.view.dom
    const preserveTextboxSelection = (event: MouseEvent) => {
      if (
        st.disposed ||
        editor.isDestroyed ||
        options.active?.() === false ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.detail >= 2
      )
        return
      const wrapper =
        event.target instanceof Element
          ? event.target.closest('.doc-textbox')?.closest('.doc-protected')
          : null
      const selection = editor.state.selection
      if (
        !wrapper ||
        wrapper.classList.contains('doc-content-editing') ||
        !(selection instanceof NodeSelection) ||
        editor.view.nodeDOM(selection.from) !== wrapper
      )
        return
      // The node view already selected this object. Native caret placement on
      // the first focus would otherwise replace that selection after mouseup.
      event.preventDefault()
      editor.view.focus()
    }
    dom.addEventListener('mousedown', preserveTextboxSelection)
    return () => dom.removeEventListener('mousedown', preserveTextboxSelection)
  })

  const pickDocumentImage = async (isRequestCurrent: () => boolean = () => true) => {
    const owner = st.doc?.parsed
    const isCurrent = () =>
      !st.disposed &&
      !editor.isDestroyed &&
      editor.isEditable &&
      st.doc?.parsed === owner &&
      isRequestCurrent()
    if (!owner || !isCurrent()) return
    const picked = await host.pickImage()
    if (!picked || !isCurrent()) return
    await insertImageFromDataUrl(
      editor,
      `data:${picked.mime};base64,${picked.base64}`,
      t('ribbonPictureLabel', { name: picked.name }),
      isCurrent,
    )
  }
  const releaseHost = bindDocsHost(editor, host)
  // the math font, declared once the document holds an equation (fonts.md, The math font)
  watchEquations(editor)
  $effect(() => () => {
    st.disposed = true
    cancelPhasedContent(editor.view)
    releaseHost()
    editor.destroy()
  })

  return {
    editor,
    pickDocumentImage,
  }
}

export type DocumentEditor = ReturnType<typeof createDocumentEditor>
