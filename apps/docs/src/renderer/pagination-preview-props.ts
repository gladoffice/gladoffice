// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type {
  CommentInfo,
  HeaderFooter,
  HfImage,
  HfPartInfo,
  PagePicture,
  SectionInfo,
  SectionSettings,
  ParsedDoc,
} from '@gladoffice/docx-engine'

import {
  type HfSet,
  type BlockBox,
  type BlockMetaOf,
  type PageNoteItem,
  type PageSlice,
} from '@gladoffice/docs-core/pagination'

import type { EditorView } from '@tiptap/pm/view'
import { type AnchorBlock } from '@gladoffice/docs-core/editor/margin-annotations'

import type { Lang } from '@gladoffice/i18n'
export type PreviewProps = {
  /** Canvas geometry (final section): clone width, single-section fallbacks */
  section: SectionSettings
  /** canvas content-area top (px): the first section's effective top margin, the paper's padding-top */
  canvasTop: number
  /** All sections: for per-page paper geometry (empty array = single section per `section`) */
  sections: SectionInfo[]
  /** settings.xml w:mirrorMargins: even pages swap the side margins */
  mirrorMargins?: boolean
  /** the elements that end the sections of a list that long */
  sectionEnds: (count: number) => ReadonlySet<Node | null>
  /** rId → header/footer parts (multi-section picks by each section's references) */
  hfParts: Record<string, HfPartInfo>
  /** Paragraph styles for STYLEREF (docs-layout-fields.md), separator and w:footnotePr placement. */
  parsed: Pick<
    ParsedDoc,
    | 'styles'
    | 'docDefaults'
    | 'footnoteSeparator'
    | 'footnoteProps'
    | 'splitPgBreakAndParaMark'
    | 'blocks'
  >
  /** canvas column mode: 'mixed' = per-block column layout decorations */
  colMode: 'none' | 'mixed'
  hf: HfSet
  watermark: string | null
  pageColor?: string | null
  pagePicture?: PagePicture
  /** unsaved Design → Watermark edit: draw `watermark` as the ghost text and hide the parsed WordArt shape */
  watermarkDirty?: boolean
  /** unsaved picture watermark (set_watermark image): drawn in place of the parsed watermark shape */
  watermarkPicture?: HfImage | null
  /** docxIndex → parse-layer pagination constraints (keepNext/widow/table-row flags) */
  blockMetaOf?: BlockMetaOf
  /** Per-page footnote collection (referencing page → entry list), for page-bottom rendering */
  pageFootnotesOf?: (blocks: BlockBox[], slices: PageSlice[]) => PageNoteItem[][]
  /** Endnote entries (placed together at the document end, take part in slicing, may continue across pages) */
  endnoteItems?: PageNoteItem[]
  /** Multi-section: the strip a section shows (pending edits, Link to Previous, inheritance) */
  resolveHf?: (
    sections: SectionInfo[],
    sectionIndex: number,
    kind: 'header' | 'footer',
    variant: 'default' | 'first' | 'even',
  ) => { value: HeaderFooter | null; images?: HfImage[] }
  /**
   * Clears the canvas page-gap decorations before the snapshot measure. In-table
   * gap/repeated-header widgets are extra <tr>s that consume rowspan slots, so a
   * vMerge-heavy table measures with collapsed columns (exploding row heights)
   * while they are present; the canvas rebuilds them on its next debounced
   * remeasure after the snapshot.
   */
  clearPageGaps?: () => void
  /** Comment threads: open threads print as Word-style margin balloons (scaled sheet + markup strip) */
  comments?: CommentInfo[]
  /** parsed blocks: anchors for comment ranges that never produced a text mark (cross-paragraph / image / table ranges) */
  anchorBlocks?: AnchorBlock[]
  /** editor view while the canvas is in balloon mode (print view, All Markup): deletions / format changes print as margin balloons */
  revisionView?: EditorView | null
  onExportPdf: () => void
  /** a PDF or page-image export runs: Export PDF is busy and joins it (docs-pdf-export.md, Progress) */
  exportBusy?: boolean
  /** the running export's status line, shown in the toolbar while `exportBusy` */
  exportStatus?: string
  /** closed while its export runs: laid out but not shown until the export ends */
  hidden?: boolean
  onClose: () => void
  /** Ctrl/Cmd+click on a link in a page: the editor's Open Hyperlink (allowlisted targets only) */
  onOpenLink?: (href: string) => void
  /** While true (e.g. the print dialog is stacked on top), Escape must not close the preview */
  suppressEscape?: boolean

  lang: Lang
  /** The owning editor; explicit so embedded editors do not share a snapshot source. */
  source: HTMLElement | null
}
