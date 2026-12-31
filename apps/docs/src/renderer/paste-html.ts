// SPDX-License-Identifier: Apache-2.0
/**
 * What the document editor does with a paste (docs/spec/docs-native-clipboard.md): loaded while
 * idle, or by a paste before that, which waits for it (paste-queue.ts).
 */
import { linkRemotePictures } from '@gladoffice/ui/pasted-html'
import { cleanPastedHtml, htmlFallbackText } from './paste-html-cleanup'
import { pasteTextSlice, singleCellPasteText } from '@gladoffice/docs-core/editor/paste-text'
import { noteMissingPictures, pasteReader } from '@gladoffice/docs-core/editor/paste-source'
import {
  pastedCellBorders,
  pastedControl,
  withRtfPictures,
} from '@gladoffice/docs-core/editor/paste-word'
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
import { Fragment, Slice as PmSlice, DOMParser as PmDOMParser } from '@tiptap/pm/model'
import {
  caretFontSlots,
  fillMissingRunFonts,
  isForeignPasteHtml,
} from '@gladoffice/docs-core/editor/paste-web-html'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { cellRoom, pastedPicture, placePicture } from '@gladoffice/docs-core/editor/image-actions'
import {
  copiedPlaceAndLook,
  inlineCopiedPictures,
} from '@gladoffice/docs-core/editor/paste-picture'
import { cellOf } from '@gladoffice/docs-core/editor/place'
import {
  looksLikeMarkdown,
  markdownPasteHtmlOffThread,
} from '@gladoffice/docs-core/editor/markdown-paste'
import { addBodies, copyBody, type CopiedBody } from './review-actions'
import { moveBookmarks, ownCopy } from '@gladoffice/docs-core/editor/own-copy'
import { isInTable } from '@tiptap/pm/tables'
import type { EditorProps, EditorView } from '@tiptap/pm/view'
import { freshDragCopy } from '@gladoffice/docs-core/editor/drag-copy'
import { getLang } from '@gladoffice/docs-core/i18n/locale'
import { pasteStrings } from '@gladoffice/docs-core/i18n/strings-paste'
import { showToast } from '@gladoffice/ui/toast-bus'
import type { StoreUndo } from './document-controller.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { Hold } from './paste-queue'

Object.assign(pasteReader, {
  cellBorders: pastedCellBorders,
  control: pastedControl,
  placeAndLook: copiedPlaceAndLook,
  // ProseMirror hands over the HTML only.
  pictures: (source: string) => {
    const event = window.event as ClipboardEvent | undefined
    const rtf = event?.clipboardData?.getData('text/rtf')
    const { html, missing } = withRtfPictures(source, rtf || '')
    if (missing) noteMissingPictures()
    return inlineCopiedPictures(html)
  },
} satisfies Partial<typeof pasteReader>)

const NOTHING_READ = { source: '', html: '', missing: 0 }

// Cells hold headings as paragraphs. A body heading would split the table to fit outside it.
function cellParagraphs(view: EditorView, slice: PmSlice) {
  if (!isInTable(view.state)) return slice
  const { docHeading, docParagraph } = view.state.schema.nodes
  const blocks = slice.content.content.map((node) =>
    node.type === docHeading ? docParagraph.create(node.attrs, node.content) : node,
  )
  return new PmSlice(Fragment.from(blocks), slice.openStart, slice.openEnd)
}

/** Paste this document's own copy: whole blocks take the place of an empty paragraph. */
function pasteOwn(view: EditorView, slice: PmSlice): boolean {
  const { content } = slice
  const { tr, doc, selection } = view.state
  const from = selection.$from
  // rows, and a table inside a table, are the table editing's to paste
  const role = content.firstChild?.type.spec.tableRole
  if (role === 'row' || (role === 'table' && isInTable(view.state))) return false
  const empty = selection.empty && from.depth === 1 && !from.parent.content.size
  if (empty && doc.type.validContent(content))
    tr.replaceWith(from.before(1), from.after(1), content)
  else tr.replaceSelection(cellParagraphs(view, slice))
  moveBookmarks(tr, content, tr.mapping.map(selection.from, -1))
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'))
  return true
}

export function createPasteHandling(
  panels: DocumentPanels,
  hold: Hold,
  withNextEdit: StoreUndo['withNextEdit'],
) {
  const { editorRef } = panels
  /** pictures of other sites that became links; told only when that HTML is what gets pasted */
  let linkedPictures = 0
  /** pictures the clipboard names but does not hold (paste-word.ts) */
  let missingPictures = 0
  const noteLinkedPictures = (count = linkedPictures) => {
    const { missing, linked } = pasteStrings[getLang()]
    // one notice, as a second one would take its place
    const said = [...(missingPictures ? [missing] : []), ...(count ? [linked] : [])]
    linkedPictures = missingPictures = 0
    if (said.length) showToast(said.join(' '), 'info')
  }
  /** what this document copied itself, when the paste in hand names it */
  let own: PmSlice | null = null
  let copied: CopiedBody[] = []
  /** the HTML of the paste in hand, with the pictures its RTF holds */
  let read = NOTHING_READ
  /** a paste is on its way; a drop asks transformPasted too, but lands elsewhere than the caret */
  let pasting = false
  const readPasted = (source: string, rtf = '') => {
    if (read.source !== source) read = { source, ...withRtfPictures(source, rtf) }
    return read
  }
  /**
   * The HTML of a Markdown paste, inserted at the selection; false when it cannot be (the
   * caller pastes the text as it is).
   */
  const insertMarkdownHtml = (view: EditorView, markdownHtml: string): boolean => {
    try {
      // cleanPastedHtml unwraps <li><p>…</p></li> from loose lists —
      // docListItem only allows inline content and would shatter them.
      const pictures = linkRemotePictures(markdownHtml)
      const dom = new window.DOMParser().parseFromString(
        trustedHtml(cleanPastedHtml(markdownHtml, pictures)),
        'text/html',
      )
      const parser = PmDOMParser.fromSchema(view.state.schema)
      const { $from: fromPosition, empty: selEmpty } = view.state.selection
      if (
        selEmpty &&
        fromPosition.parent.isTextblock &&
        fromPosition.parent.content.size === 0 &&
        fromPosition.depth === 1
      ) {
        // same wholesale replace as block HTML onto an empty paragraph
        const parsed = parser.parse(dom.body)
        if (parsed.content.childCount === 0) return false
        view.dispatch(
          view.state.tr.replaceWith(fromPosition.before(1), fromPosition.after(1), parsed.content),
        )
      } else {
        const slice = cellParagraphs(view, parser.parseSlice(dom.body))
        view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView())
      }
      noteLinkedPictures(pictures.linked)
      return true
    } catch {
      return false
    }
  }

  return {
    transformPastedHTML: (source, view) => {
      const { html, missing } = readPasted(source)
      const pictures = linkRemotePictures(html)
      linkedPictures = pictures.linked
      missingPictures = missing
      const cleaned = cleanPastedHtml(html, pictures)
      const cell = cellOf(view.state)
      const room = cellRoom(cell)
      return cell ? inlineCopiedPictures(cleaned, room > 0 ? room : undefined) : cleaned
    },

    /** the DOM paste event, before ProseMirror reads it */
    arrives: (event: ClipboardEvent) => {
      linkedPictures = 0
      missingPictures = 0
      read = NOTHING_READ
      pasting = true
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
    },
    clipboardTextParser: (text, pasteContext, _plain, view) =>
      pasteTextSlice(text, pasteContext, view),
    transformPasted: (dropped, view) => {
      const tracked = !!editorRef.current?.storage.trackChanges.enabled
      copied = []
      own = ownCopy(view, (...named) => copyBody(panels, copied, ...named), tracked)
      if (own) return own
      const fresh = freshDragCopy(dropped, view)
      const slice = pasting ? cellParagraphs(view, fresh) : fresh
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
    handlePaste: (view, event, slice) => {
      pasting = false
      const data = event.clipboardData
      if (!data) return false
      if (own && slice === own) {
        if (copied.length) withNextEdit(() => addBodies(panels, copied))
        return pasteOwn(view, slice)
      }
      const { html } = readPasted(data.getData('text/html'))
      read = NOTHING_READ
      if (!html) missingPictures = 0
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
      const imageFile = [...data.items].find((item) => item.type.startsWith('image/'))?.getAsFile()
      const text = data.getData('text/plain')
      // image-only copies keep the bitmap even when text/plain carries the
      // source URL (browser "Copy image" does that) — Word pastes the picture
      if (imageFile && (!text.trim() || imageOnlyHtml) && !html.includes('data-image-meta')) {
        hold(view, pastedPicture(imageFile), noteMissingPictures, (attrs) => {
          if (attrs && editorRef.current)
            placePicture(editorRef.current, attrs, { over: true, focus: false })
        })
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
        // files), so the paste lands a moment later, where the selection is now; past a
        // limit the text pastes as it is
        hold(view, markdownPasteHtmlOffThread(text), null, (markdownHtml) => {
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
  } satisfies EditorProps & { arrives: (event: ClipboardEvent) => void }
}
