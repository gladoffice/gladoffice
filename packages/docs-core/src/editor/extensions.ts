// SPDX-License-Identifier: Apache-2.0; Modified by GladOffice.
// Modified by GladOffice.
import { SmartArtPickExtension } from './smartart-pick'
import { ScriptFonts } from './script-fonts'
import { PressSelectionSync } from './press-selection'
import { Extension } from '@tiptap/core'
import { ControlLocks } from './control-locks'
import { StreamingTailGuardExtension } from './streaming-tail-guard'
import { Gapcursor } from '@tiptap/extensions'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { installProseMirrorPerf } from './prosemirror-perf'
import { withHtmlInertAttributes } from './html-inert'
import { borderLineCss } from './hf-dom'
import {
  FloatVShiftsExtension,
  PaginationGapsExtension,
  RowFillsExtension,
} from './pagination-gaps'
import { LayoutFieldsExtension } from './layout-field-decos'
import { CaretMarksMemory } from './caret-marks'
import { ColumnLayoutExtension } from './column-layout'
import { TableHandle } from './table-handle'
import { TrackChangesExtension } from './revisions'
import {
  BoldMark,
  BookmarkMark,
  CommentMark,
  DelMark,
  InsMark,
  CtrlCheckboxMark,
  InlineSdtMark,
  DocPtabMark,
  InstrFieldMark,
  SymMark,
  ItalicMark,
  LinkMark,
  RefFieldMark,
  RevisionOriginalExtension,
  RprChangeMark,
  StrikeMark,
  TextStyleMark,
  UnderlineMark,
} from './marks'
import { FormatOffClearExtension } from './format-off-clear'
import {
  DropCapExtension,
  EaHintQuotesExtension,
  PPrChangeExtension,
  ParaBorderMergeExtension,
  ParaMarkDelExtension,
  PendingCommentHighlightExtension,
  ResolvedCommentsExtension,
  SdtExtension,
  SearchHighlightExtension,
  TabStopExtension,
  WsRunLineHeightExtension,
} from './decoration-extensions'
import { ParaFrameRowExtension } from './para-frame'
import { JustifyShrinkExtension } from './justify-shrink'
import { CjkPunctShrinkExtension } from './cjk-punct-shrink'
import { AutoDirectionExtension } from './direction'
import { AutoCorrectExtension } from './autocorrect'
import { InactiveSelectionExtension } from './inactive-selection'
import { FieldCodesExtension } from './field-codes'
import { AiQueueAnchorsExtension } from './ai-queue-anchors'
import { CheckboxToggleExtension } from './checkbox-toggle'
import { PageGapNavExtension } from './page-gap-nav'
import { TrailingTableExitExtension } from './trailing-table-exit'
import {
  DocDocument,
  DocText,
  DocNoteRef,
  DocXeMark,
  DocRuby,
  DocEqLayout,
  DocInlineImage,
  DocInlineMath,
  DocHardBreak,
  DocsUndoRedo,
} from './extensions/inline-nodes'
import {
  WordSelectAllDelete,
  HeadingEnterNextStyle,
  EnterReplacesSelection,
  WordEditorShortcuts,
  MacKeys,
} from './extensions/keyboard'
import { DocParagraph, DocHeading, DocListItem } from './extensions/block-nodes'
import { LineFactorExtension } from './extensions/line-factor'
import { AnchorLineExtension, ListNumberingExtension } from './extensions/list-numbering'
import {
  DocTable,
  DocTableRow,
  DocTableCell,
  DocTableHeader,
  DocCellBoxes,
  DocNestedTable,
  NativeTableSupport,
} from './extensions/tables'
import { TableStyleLook } from './extensions/table-look'
import { ImageCopyExtension } from './extensions/pictures'
import { DocProtected } from './extensions/protected-node'
import { NoteNumbers } from './extensions/note-numbers'
import { SectionBreakKeeper } from './extensions/section-breaks'
export { clipboardParaAttrs } from './extensions/block-attrs'
export type { DomSpec } from './extensions/block-attrs'
export {
  DocDocument,
  DocText,
  DocNoteRef,
  DocXeMark,
  DocRuby,
  DocInlineImage,
  DocInlineMath,
  DocHardBreak,
  TextboxParagraph,
  textboxSubExtensions,
} from './extensions/inline-nodes'
export {
  WordSelectAllDelete,
  HeadingEnterNextStyle,
  EnterReplacesSelection,
  WordEditorShortcuts,
  MacKeys,
} from './extensions/keyboard'
export { DocParagraph, DocHeading, DocListItem } from './extensions/block-nodes'
export type { ListNumberingStorage } from './extensions/block-nodes'
export { LineFactorExtension } from './extensions/line-factor'
export {
  anchorLineSpec,
  sideAnchorLine,
  AnchorLineExtension,
  ListNumberingExtension,
} from './extensions/list-numbering'
export {
  borderWidthPx,
  borderSnapDeltaPx,
  bdDeltaCss,
  tableRowEatCss,
  rowHeightCss,
  cellClipStyle,
  cellWritingMode,
  cellVAlignGridCss,
  tableBordersCss,
  outerBorderPx,
  tableEdgeBorders,
  modelEdgeBorders,
  cellPadCss,
  rtlStartMarginCss,
  DocTable,
  DocTableRow,
  DocTableCell,
  DocTableHeader,
  DocCellBoxes,
  DocNestedTable,
  deleteSelectedWholeTable,
  TABLE_TRAILING_SKIP,
  NativeTableSupport,
} from './extensions/tables'
export type { CellMarTwips, TableBordersAttr } from './extensions/tables'
export {
  setLazyMediaHashes,
  pictureFilterCss,
  ImageCopyExtension,
  findFloatImageAt,
  runPicturePos,
} from './extensions/pictures'
export { DocProtected } from './extensions/protected-node'
export { textboxBandBottom, textboxBandTop } from './extensions/protected-box-spec'
export {
  buildProtectedDom,
  protectedText,
  preventProtectedLineBreak,
} from './extensions/protected-editing'
export type { ProtectedContentEditor } from './extensions/protected-editing'

installProseMirrorPerf()

export { borderLineCss }
export * from './marks'
export * from './decoration-extensions'

// ---- find & replace highlighting ----

export interface SearchHighlight {
  ranges: Array<{ from: number; to: number }>
  activeIndex: number
}

/**
 * Word's AutoFormat-as-you-type for links: a URL followed
 * by a space or Enter turns into a hyperlink. Runs on keydown BEFORE the key
 * itself applies (marks the URL, then lets the key proceed), matching Word's
 * behavior of linkifying the word just completed. Trailing punctuation stays
 * outside the link, and existing links are left alone.
 */
// \ufffc is textBetween's stand-in for inline leaves (breaks, images, note refs):
// a URL must stop there or the match would swallow the atom and the text after it
const AUTOLINK_URL = /(?:https?:\/\/|www\.)[^\s\ufffc]+$/i
const AUTOLINK_TRAILING = /[.,;:!?)\]}'"\u00bb\u203a]+$/

export const AutoLinkOnDelimiter = Extension.create({
  name: 'autoLinkOnDelimiter',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('autoLinkOnDelimiter'),
        props: {
          handleKeyDown(view, event) {
            if (event.key !== ' ' && event.key !== 'Enter') return false
            if (event.altKey || event.ctrlKey || event.metaKey) return false
            const { state } = view
            const { $from, empty } = state.selection
            if (!empty || !view.editable || !$from.parent.isTextblock) return false
            const linkType = state.schema.marks.link
            if (!linkType) return false
            const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
            const match = AUTOLINK_URL.exec(before)
            if (!match) return false
            let url = match[0]
            const trailing = AUTOLINK_TRAILING.exec(url)
            if (trailing) url = url.slice(0, -trailing[0].length)
            if (url.length < 5) return false
            const start = $from.pos - ($from.parentOffset - match.index)
            const end = start + url.length
            // already inside a link (typing after one, or re-delimiting): leave it
            if (state.doc.rangeHasMark(start, end, linkType)) return false
            const href = /^www\./i.test(url) ? `http://${url}` : url
            view.dispatch(state.tr.addMark(start, end, linkType.create({ href, rId: null })))
            return false // the space/Enter itself proceeds normally
          },
        },
      }),
    ]
  },
})

// pasted HTML fills no attribute unless its parseHTML validates it (html-inert.ts)
export const editorExtensions = withHtmlInertAttributes([
  StreamingTailGuardExtension,
  ControlLocks,
  ScriptFonts,
  DocDocument,
  DocText,
  DocHardBreak,
  DocNoteRef,
  DocXeMark,
  DocRuby,
  DocEqLayout,
  DocInlineImage,
  DocInlineMath,
  DocParagraph,
  DocHeading,
  DocListItem,
  DocTable,
  DocTableRow,
  DocTableCell,
  DocTableHeader,
  DocNestedTable,
  DocCellBoxes,
  DocProtected,
  SmartArtPickExtension,
  BoldMark,
  ItalicMark,
  UnderlineMark,
  StrikeMark,
  LinkMark,
  RefFieldMark,
  InstrFieldMark,
  SymMark,
  CtrlCheckboxMark,
  InlineSdtMark,
  DocPtabMark,
  RprChangeMark,
  TextStyleMark,
  FormatOffClearExtension,
  BookmarkMark,
  CommentMark,
  InsMark,
  DelMark,
  DocsUndoRedo,
  SearchHighlightExtension,
  PendingCommentHighlightExtension,
  ResolvedCommentsExtension,
  FieldCodesExtension,
  NativeTableSupport,
  TableHandle,
  // the last extension's plugin goes first: the recorder compares the rows before this restyles them
  TableStyleLook,
  TrackChangesExtension,
  SectionBreakKeeper,
  NoteNumbers,
  LineFactorExtension,
  ListNumberingExtension,
  AnchorLineExtension,
  PaginationGapsExtension,
  RowFillsExtension,
  FloatVShiftsExtension,
  LayoutFieldsExtension,
  InactiveSelectionExtension,
  PressSelectionSync,
  AiQueueAnchorsExtension,
  CheckboxToggleExtension,
  PageGapNavExtension,
  TrailingTableExitExtension,
  Gapcursor,
  ImageCopyExtension,
  EnterReplacesSelection,
  HeadingEnterNextStyle,
  WordSelectAllDelete,
  AutoLinkOnDelimiter,
  AutoCorrectExtension,
  WordEditorShortcuts,
  MacKeys,
  CaretMarksMemory,
  ColumnLayoutExtension,
  TabStopExtension,
  JustifyShrinkExtension,
  CjkPunctShrinkExtension,
  WsRunLineHeightExtension,
  EaHintQuotesExtension,
  DropCapExtension,
  ParaBorderMergeExtension,
  ParaFrameRowExtension,
  SdtExtension,
  PPrChangeExtension,
  ParaMarkDelExtension,
  RevisionOriginalExtension,
  AutoDirectionExtension,
])
