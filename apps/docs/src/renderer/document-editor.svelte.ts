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
import { linkRemotePictures } from '@gladoffice/ui/pasted-html'
import { cleanPastedHtml, htmlFallbackText } from './paste-html-cleanup'
import { withRtfPictures } from '@gladoffice/docs-core/editor/paste-word'
import { pasteTextSlice, singleCellPasteText } from '@gladoffice/docs-core/editor/paste-text'
import {
  beginForeignPaste,
  stashPastePayload,
  defaultPasteMode,
  consumeForeignPaste,
  mergeFormattingFragment,
  caretStyleMark,
  caretParaFormat,
  takeTextReroute,
  lastForeignPasteMode,
} from '@gladoffice/docs-core/editor/paste-options'
import { Slice as PmSlice, DOMParser as PmDOMParser } from '@tiptap/pm/model'
import {
  caretFontSlots,
  fillMissingRunFonts,
  isForeignPasteHtml,
} from '@gladoffice/docs-core/editor/paste-web-html'
import { blobToDataUrl } from '@gladoffice/platform/base64'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import {
  looksLikeMarkdown,
  markdownPasteHtmlOffThread,
} from '@gladoffice/docs-core/editor/markdown-paste'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { commentAnchors } from '@gladoffice/docs-core/editor/comments'
import { copyBody, reconcileDeleted, reconcileDeletedNotes } from './review-actions'
import { moveBookmarks, ownCopy } from '@gladoffice/docs-core/editor/math-clipboard'
import { renumber } from '@gladoffice/docs-core/ai/note-ops'
import { TRACK_IGNORE } from '@gladoffice/docs-core/editor/revisions'
import { NodeSelection } from '@tiptap/pm/state'
import { isInTable } from '@tiptap/pm/tables'
import type { EditorView } from '@tiptap/pm/view'
import { freshDragCopy, noteDrop } from '@gladoffice/docs-core/editor/drag-copy'
import { bindDocsHost } from '@gladoffice/docs-core/host'
import { watchEquations } from './gladoffice-fonts'
import { cancelPhasedContent } from '@gladoffice/docs-core/phased-content'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentState } from './document-state.svelte'
import type { DocumentControllerOptions } from './document-controller.svelte'

/** what this part reads from parts of the controller created after it, read on use */
interface DocumentEditorLate {
  readonly isProtected: boolean
}

const NOTHING_READ = { source: '', html: '', missing: 0 }

/** Paste this document's own copy: whole blocks take the place of an empty paragraph. */
function pasteOwn(view: EditorView, { content, openStart, openEnd }: PmSlice): boolean {
  const { tr, doc, selection } = view.state
  const from = selection.$from
  // rows, and a table inside a table, are the table editing's to paste
  const role = content.firstChild?.type.spec.tableRole
  if (role === 'row' || (role === 'table' && isInTable(view.state))) return false
  const empty = selection.empty && from.depth === 1 && !from.parent.content.size
  if (empty && doc.type.validContent(content))
    tr.replaceWith(from.before(1), from.after(1), content)
  else tr.replaceSelection(new PmSlice(content, openStart, openEnd))
  moveBookmarks(tr, content, tr.mapping.map(selection.from, -1))
  let notes = false
  content.descendants((node) => void (notes ||= node.type.name === 'docNoteRef'))
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
  if (!notes) return true
  // new numbers are no tracked change, and one Undo takes them back with the paste
  const numbers = view.state.tr.setMeta(TRACK_IGNORE, true).setMeta('appendedTransaction', tr)
  for (const kind of ['footnote', 'endnote'] as const) renumber(numbers, kind)
  if (numbers.docChanged) view.dispatch(numbers)
  return true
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
  const {
    editorRef,
    noteLinkedPictures,
    insertMarkdownHtml,
    forceRender,
    dirtyRef,
    deletedComments,
    commentsLiveRef,
    setCommentsDirty,
  } = panels
  const { host, t } = st
  /** what this document copied itself, when the paste in hand names it */
  let own: PmSlice | null = null
  /** the HTML of the paste in hand, with the pictures its RTF holds */
  let read = NOTHING_READ
  const readPasted = (source: string, rtf = '') => {
    if (read.source !== source) read = { source, ...withRtfPictures(source, rtf) }
    return read
  }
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
        transformPastedHTML: (source) => {
          const { html, missing } = readPasted(source)
          const pictures = linkRemotePictures(html)
          panels.linkedPictures = pictures.linked
          panels.missingPictures = missing
          return cleanPastedHtml(html, pictures)
        },
        // plain-text paste takes the insertion point's formatting like typing
        // (Word Keep Text Only) — the default parser misses storedMarks (r172)
        clipboardTextParser: (text, pasteContext, _plain, view) =>
          pasteTextSlice(text, pasteContext, view),
        handleDOMEvents: {
          drop: noteDrop,
          paste: (_view, event) => {
            panels.linkedPictures = 0
            panels.missingPictures = 0
            read = NOTHING_READ
            const of = (type: string) => event.clipboardData?.getData(type) ?? ''
            const { html } = readPasted(of('text/html'), of('text/rtf'))
            const armed = beginForeignPaste(html)
            stashPastePayload(
              armed
                ? {
                    html,
                    text: of('text/plain'),
                    mode: defaultPasteMode(),
                  }
                : null,
            )
            return false
          },
        },
        // foreign-HTML paste, by the armed mode: 'source' fills runs that still
        // have no concrete font after the parse (generic-only family chains
        // like `sans-serif`) with the insertion point's font slots (r181);
        // 'merge' formats the whole fragment like typing at the insertion
        // point, keeping emphasis and structure; 'text' passes through — the
        // handlePaste reroute below sends it down the plain-text lane
        transformPasted: (dropped, view) => {
          own = ownCopy(view, (...copied) => copyBody(panels, ...copied))
          if (own) return own
          const slice = freshDragCopy(dropped, view)
          const mode = consumeForeignPaste()
          if (!mode || mode === 'text') return slice
          const schema = view.state.schema
          const markType = schema.marks.docTextStyle
          if (!markType) return slice
          const marks = view.state.storedMarks ?? view.state.selection.$from.marks()
          if (mode === 'merge') {
            return new PmSlice(
              mergeFormattingFragment(
                slice.content,
                schema,
                caretStyleMark(marks, schema),
                caretParaFormat(view.state.selection.$from, schema),
              ),
              slice.openStart,
              slice.openEnd,
            )
          }
          const slots = caretFontSlots(marks, markType)
          if (!slots) return slice
          return new PmSlice(
            fillMissingRunFonts(slice.content, slots, schema),
            slice.openStart,
            slice.openEnd,
          )
        },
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
        handlePaste: (view, event, slice) => {
          const data = event.clipboardData
          if (!data) return false
          if (own && slice === own) return pasteOwn(view, slice)
          const { html } = readPasted(data.getData('text/html'))
          read = NOTHING_READ
          if (!html) panels.missingPictures = 0
          // text-mode foreign paste (default setting or chip choice): the whole
          // payload goes down the plain-text lane, formatting like typing
          if (takeTextReroute()) {
            const plain = data.getData('text/plain') || htmlFallbackText(html)
            if (plain) {
              const slice = pasteTextSlice(plain, view.state.selection.$from, view)
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
              return true
            }
          }
          // a lone unformatted spreadsheet cell is a text paste (the r146 unwrap
          // turns it into text) and takes the insertion point's formatting like
          // typing (r172) — the HTML lanes below keep no marks for it and would
          // land it in the theme font (r176: Sheets cell → Docs pasted as Aptos)
          if (html) {
            const cellText = singleCellPasteText(html)
            if (cellText !== null) {
              const slice = pasteTextSlice(cellText, view.state.selection.$from, view)
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
              return true
            }
          }
          // web-copied images (r139): "Copy image" in a browser puts a bitmap +
          // an <img src="http..."> HTML fragment + often the URL as text/plain
          // on the clipboard. Detect image-only HTML so the bitmap wins over
          // text parsing; a bitmap-less copy pastes a link to the picture, which
          // is never fetched (our parse rules are data:-only).
          let htmlImgSrcs: string[] = []
          let htmlHasText = false
          if (html) {
            try {
              const imgDom = new window.DOMParser().parseFromString(trustedHtml(html), 'text/html')
              htmlImgSrcs = [...imgDom.querySelectorAll('img')]
                .map((img) => img.getAttribute('src') ?? '')
                .filter(Boolean)
              htmlHasText = (imgDom.body.textContent ?? '').trim().length > 0
            } catch {
              /* unparseable html: treat as not-an-image copy */
            }
          }
          // a site's address, or the temporary file Word names beside the bitmap it copies.
          // Not data: in-app copies carry data-image-meta and must keep
          // going through the DocProtected parse rules (size/align/wrap round-trip
          // preserved); only web copies divert to bitmap/fetch handling
          const imageOnlyHtml =
            htmlImgSrcs.length > 0 &&
            !htmlHasText &&
            htmlImgSrcs.every((src) => /^(https?|file):\/\//i.test(src))
          // pasting block HTML onto an empty paragraph: replace wholesale (ProseMirror's default
          // first-block merge would demote headings to body text; Word keeps the source block format on empty paragraphs)
          const { $from: fromPosition, empty: selEmpty } = view.state.selection
          if (
            !imageOnlyHtml &&
            html &&
            selEmpty &&
            fromPosition.parent.isTextblock &&
            fromPosition.parent.content.size === 0 &&
            fromPosition.depth === 1
          ) {
            try {
              const dom = new window.DOMParser().parseFromString(
                trustedHtml(cleanPastedHtml(html)),
                'text/html',
              )
              const parsed = PmDOMParser.fromSchema(view.state.schema).parse(dom.body)
              if (parsed.content.childCount > 0) {
                // this lane re-parses and dispatches itself, bypassing
                // transformPasted — apply the armed paste mode to foreign
                // fragments here too (r181; the empty paragraph's pilcrow
                // memory lives in storedMarks, caret-marks.ts)
                let content = parsed.content
                if (isForeignPasteHtml(html)) {
                  const schema = view.state.schema
                  const markType = schema.marks.docTextStyle
                  const marks = view.state.storedMarks ?? fromPosition.marks()
                  if (lastForeignPasteMode() === 'merge') {
                    content = mergeFormattingFragment(
                      content,
                      schema,
                      caretStyleMark(marks, schema),
                      caretParaFormat(fromPosition, schema),
                    )
                  } else {
                    const slots = markType ? caretFontSlots(marks, markType) : null
                    if (slots) content = fillMissingRunFonts(content, slots, schema)
                  }
                }
                view.dispatch(
                  view.state.tr.replaceWith(fromPosition.before(1), fromPosition.after(1), content),
                )
                noteLinkedPictures()
                return true
              }
            } catch {
              /* fall back to default paste on parse failure */
            }
          }
          const imageFile = [...data.items]
            .find((item) => item.type.startsWith('image/'))
            ?.getAsFile()
          const text = data.getData('text/plain')
          // image-only copies keep the bitmap even when text/plain carries the
          // source URL (browser "Copy image" does that) — Word pastes the picture
          if (imageFile && (!text.trim() || imageOnlyHtml)) {
            // an unreadable picture pastes nothing
            void blobToDataUrl(imageFile).then(
              (dataUrl) => {
                const ed = editorRef.current
                if (ed) void insertImageFromDataUrl(ed, dataUrl, 'Image (pasted)')
              },
              () => {},
            )
            return true
          }
          // a bitmap-less web image copy is never fetched (no third-party
          // requests); the default paste links to it instead
          if (!imageFile && imageOnlyHtml) {
            noteLinkedPictures()
            return false
          }
          // text/plain-only Markdown (code blocks, terminals, .md files, LLM
          // output): convert and insert as formatted content instead of literal
          // "## Heading" / "**bold**" characters
          if (!html && text && looksLikeMarkdown(text.replace(/\r\n?/g, '\n'))) {
            // parsed in a worker with a time limit (docs/spec/quality.md, Malformed
            // files), so the paste lands a moment later, at the selection as it is then;
            // past a limit the text pastes as it is
            void markdownPasteHtmlOffThread(text).then((markdownHtml) => {
              if (view.isDestroyed) return
              if (markdownHtml !== null && insertMarkdownHtml(view, markdownHtml)) return
              const slice = pasteTextSlice(text, view.state.selection.$from, view)
              view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
              noteLinkedPictures()
            })
            return true
          }
          // the default paste inserts the slice transformPastedHTML cleaned
          noteLinkedPictures()
          return false
        },
      },
      onTransaction: () => forceRender(),
      onSelectionUpdate: () => forceRender(),
      // typing in the main document takes ribbon routing back from any textbox
      onFocus: () => setActiveSubEditor(null),
      onUpdate: ({ editor: changed, transaction }) => {
        if (transaction.docChanged) {
          host.onDirty(true)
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
