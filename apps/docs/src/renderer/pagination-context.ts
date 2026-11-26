// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The inputs of the shared canvas pagination pipeline (mountPagination).
import type { Editor } from '@tiptap/core'
import type {
  CommentInfo,
  SectionInfo,
  SectionSettings,
  pictureWatermarkPreviewImage,
} from '@gladoffice/docx-engine'
import type { resolveHf } from './hf-sections'
import type { FootnoteArea } from './last-page-footnotes'
import type {
  BlockBox,
  BlockMeta,
  PageNoteItem,
  PageSlice,
  SectionGeom,
  SectionHfHeights,
} from '@gladoffice/docs-core/pagination'
import type { MarginHandlers } from '@gladoffice/docs-core/editor/margin-annotations'
import type { PageLayout } from '@gladoffice/docs-core/editor/goto'
import type { LayoutFields } from '@gladoffice/docs-core/layout-fields'
import type { DocState, HfView, ViewMode } from './doc-state'

type Ref<T> = { current: T }
type StateSetter<T> = (value: T | ((previous: T) => T)) => void

export interface PaginationContext {
  scroller: HTMLElement | null
  doc: DocState | null
  section: SectionSettings | null
  setPageInfo: StateSetter<{ current: number; total: number }>
  setLastPageNo: StateSetter<{ text: string; num: number } | null>
  pageLayoutRef: Ref<PageLayout | null>
  zoom: number
  canvasTop: number
  sections: SectionInfo[]
  effTopSingle: number
  effBottomSingle: number
  editor: Editor | null
  viewMode: ViewMode
  hasVertical: boolean
  measureSingleFlow: <T>(pm: HTMLElement, fn: () => T) => T
  delSectBreaks: Set<number> | undefined
  endnoteItems: PageNoteItem[]
  hfHeightsOf: (secs: SectionInfo[]) => SectionHfHeights[]
  colGeomsFor: (geoms: SectionGeom[], sections: SectionInfo[]) => SectionGeom[]
  blockMetaOf: (docxIndex: number) => BlockMeta | undefined
  singleFirstContentH: number | undefined
  mirrorMargins: boolean
  locateCaretPageRef: Ref<() => void>
  dirtyRef: Ref<boolean>
  readMode: boolean
  pageFootnotesOf: (blocks: BlockBox[], slices: PageSlice[]) => PageNoteItem[][]
  hfSections: SectionInfo[]
  hfResolveAt: (
    si: number,
    kind: 'header' | 'footer',
    variant: HfView,
  ) => ReturnType<typeof resolveHf>
  pendingWatermarkImage: ReturnType<typeof pictureWatermarkPreviewImage> | null
  watermarkDirty: boolean
  titlePg: boolean
  evenOddHf: boolean
  singleHfPx: SectionHfHeights
  colMode: 'none' | 'mixed'
  editNote: (kind: 'footnote' | 'endnote', id: string) => void
  comments: CommentInfo[]
  marginHandlersRef: Ref<MarginHandlers>
  setEndnotesAreaTop: StateSetter<number | null>
  /** the last page's footnote area (print view), null elsewhere */
  setFootnotesArea?: (area: FootnoteArea | null) => void
  setGapNoteIds: StateSetter<Set<string>>
  setHfMeasureEpoch: StateSetter<number>
  /** this pass's layout-time fields, for the edge header/footer areas */
  setLayoutFields: StateSetter<LayoutFields>
}
