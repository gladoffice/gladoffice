// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { justifyShrinkPluginKey } from '@gladoffice/docs-core/editor/justify-shrink'
import type { Editor } from '@tiptap/core'
import { type Transaction } from '@tiptap/pm/state'
import {
  type CommentInfo,
  type HeaderFooter,
  type HfImage,
  type SectionInfo,
  type SectionSettings,
  type pictureWatermarkPreviewImage,
} from '@gladoffice/docx-engine'
import type { resolveHf } from './hf-sections'
import {
  appendEndnotesBlock,
  appendFloatSpillBlock,
  assignSections,
  bumpLineSampleFontEpoch,
  carryStreamedSamples,
  endnotesAnchorY,
  createLineRectsCache,
  anchorElement,
  lineStartAnchor,
  liveSections,
  nextLineAnchor,
  measureBlocks,
  type LineAnchor,
  hfVariantOf,
  pageNumbers,
  sliceWithLineSplit,
  type SliceOutputs,
  type BlockBox,
  type BlockMeta,
  type PageNoteItem,
  pageAt,
  singleCutCell,
  columnLayoutSpecs,
  widthPassGate,
  newWidthPassState,
  resetWidthPassHistory,
  vAlignShiftSpecs,
  verticalTextSpecs,
  blockInlineExtraPx,
  sectionTopMarginSpecs,
  sectionWidthSpecs,
  mirrorMarginSpecs,
  paperWidthPx,
  pageLeftPx,
  sectionGridPitchSpecs,
  sectionCharSpaceSpecs,
  type ColumnBlockPlacement,
  sectionColumns,
  sectionFirstPages,
  sectionGeoms,
  sectionPageBox,
  effectiveTopPx,
  effectiveBottomPx,
  formatPageNumber,
  visiblePageCount,
  type SectionGeom,
  type SectionHfHeights,
  isResumePage,
  type PageSlice,
  type PassResume,
} from '@gladoffice/docs-core/pagination'
import {
  GAP_BAND,
  alignGapHfStrips,
  alignTableGapFills,
  floatFlowChangedMeta,
  insideFloatTable,
  setFloatVShifts,
  setOversizeClips,
  setPageGaps,
  setRowFills,
  syncAnchorBands,
  syncCutOverlays,
  syncFloatShifts,
  syncPageBorders,
  syncColumnSeparators,
  syncPageSheets,
  clampCellBoxTops,
  clampCellImageTops,
  pageBorderStyleOf,
  type PageGapSpec,
  LayoutBatch,
} from '@gladoffice/docs-core/editor/pagination-gaps'
import { setColumnLayout } from '@gladoffice/docs-core/editor/column-layout'
import { pageMargins } from '@gladoffice/docs-core/page-margins'
import { syncLineNumbers } from '@gladoffice/docs-core/editor/line-numbers'
import {
  syncMarginAnnotations,
  type MarginHandlers,
} from '@gladoffice/docs-core/editor/margin-annotations'
import {
  bumpHfProbeFontEpoch,
  hfHasVisibleContent,
  hfStripGeom,
  makeGapHfEl,
  hfImageHangsOnPara,
  makeHfFloatImgEl,
  type HfFloatBox,
} from '@gladoffice/docs-core/editor/hf-dom'
import { footnoteLineHeightPx, FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import type { PageLayout } from '@gladoffice/docs-core/editor/goto'
import { collectHeadings } from '@gladoffice/docs-core/editor/headings'
import { setBodyFieldResults } from '@gladoffice/docs-core/editor/layout-field-decos'
import type { LayoutFields } from '@gladoffice/docs-core/layout-fields'
import { NO_LAYOUT_FIELDS, passLayoutFields } from './layout-fields-pass'
import { applyTocPageDisplays } from '@gladoffice/docs-core/editor/toc-refresh'
import type { DocState, HfView, ViewMode } from './doc-state'
import { BlockIndex } from '@gladoffice/docs-core/pagination-index'
import { isPhasedContentPending } from '@gladoffice/docs-core/phased-content'
import {
  blocksKeepSlicing,
  firstChangedTopLevelIndex,
  singleInlineEditIndex,
  type FastPassBlock,
} from '@gladoffice/docs-core/editor/pagination-fast-path'
import { getLang } from '@gladoffice/docs-core/i18n/locale'
import { makeGapNotesEl } from './note-dom'
import { twipsToPx } from './units'

/** min gap between whole-document pagination passes while a phased open streams its tail */
const STREAMING_PASS_GAP_MS = 1500
/** passes wait at least this many times their own duration while streaming */
const STREAMING_PASS_DUTY = 4
const STREAMING_PASS_GAP_MAX_MS = 15_000
/** after an edit, the pass waits this many times its own last duration (300 ms floor) */
const EDIT_PASS_DUTY = 3
const EDIT_PASS_DEBOUNCE_MAX_MS = 2000
/** a pass re-running for its own late-applied widths / suppression: nobody is
 *  typing, so it only waits for the previous pass's DOM writes to commit */
const FOLLOW_UP_PASS_DELAY_MS = 100
/** consecutive follow-up passes a pass may schedule for itself */
const MAX_FOLLOW_UP_PASSES = 6

/** tiny stable string hash for decoration keys */
function hashStr(str: string): number {
  let h = 0
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0
  return h
}

/**
 * Document position of a measured line-start DOM anchor. posAtDOM works from the DOM
 * tree, unlike posAtCoords whose viewport hit-testing returns degenerate positions for
 * lines scrolled off-screen (which misplaced page-break markers into table bodies,
 * inflating the canvas table by a phantom anonymous row and skewing pagination).
 */
function posFromAnchor(view: Editor['view'], anchor: LineAnchor): number | undefined {
  try {
    // element anchors (picture-only lines): address the position before the
    // element via its parent + child index (offset semantics inside an atom
    // leaf's own DOM are undefined)
    const pos =
      anchor.node instanceof Element
        ? anchor.node.parentNode
          ? view.posAtDOM(
              anchor.node.parentNode,
              Array.prototype.indexOf.call(anchor.node.parentNode.childNodes, anchor.node),
            )
          : -1
        : view.posAtDOM(anchor.node, anchor.charOffset)
    return pos >= 0 ? pos : undefined
  } catch {
    return undefined
  }
}

/** w:bookmarkStart names in a block's original XML */
const BOOKMARK_NAME_RE = /<w:bookmarkStart\b[^>]*\bw:name="([^"]+)"/g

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
  colGeomsFor: (geoms: SectionGeom[]) => SectionGeom[]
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
  setGapNoteIds: StateSetter<Set<string>>
  setHfMeasureEpoch: StateSetter<number>
  /** this pass's layout-time fields, for the edge header/footer areas */
  setLayoutFields: StateSetter<LayoutFields>
}

/** Mount the shared canvas pagination pipeline; dispose before replacing its inputs. */
export function mountPagination(context: PaginationContext): () => void {
  const {
    doc,
    section,
    setPageInfo,
    setLastPageNo,
    pageLayoutRef,
    zoom,
    canvasTop,
    sections,
    effTopSingle,
    effBottomSingle,
    editor,
    viewMode,
    hasVertical,
    measureSingleFlow,
    delSectBreaks,
    endnoteItems,
    hfHeightsOf,
    colGeomsFor,
    blockMetaOf,
    singleFirstContentH,
    mirrorMargins,
    locateCaretPageRef,
    dirtyRef,
    readMode,
    pageFootnotesOf,
    hfSections,
    hfResolveAt,
    pendingWatermarkImage,
    watermarkDirty,
    titlePg,
    evenOddHf,
    singleHfPx,
    colMode,
    editNote,
    comments,
    marginHandlersRef,
    setEndnotesAreaTop,
    setGapNoteIds,
    setHfMeasureEpoch,
    setLayoutFields,
  } = context

  if (!doc || !section) {
    setPageInfo({ current: 1, total: 1 })
    setLastPageNo(null)
    pageLayoutRef.current = null
    return () => {}
  }
  const scroller = context.scroller
  if (!scroller) return () => {}
  let disposed = false
  const frames = new Set<number>()
  const queueFrame = (callback: () => void) => {
    const id = requestAnimationFrame(() => {
      frames.delete(id)
      if (!disposed) callback()
    })
    frames.add(id)
  }
  const factor = zoom / 100
  const mTopPx = canvasTop
  // shared paper = the widest section's page; narrower pages are centered on it
  const paperWPx = paperWidthPx(sections, sections[0]?.settings ?? section)
  const pageLeftOf = (set: SectionSettings) => pageLeftPx(set, paperWPx)
  const mixedPaper = sections.some((s) => pageLeftOf(s.settings) > 0.5)
  const contentH = twipsToPx(section.pageHeight) - effTopSingle - effBottomSingle
  let slices: PageSlice[] = []
  let timer: number | null = null
  let suppressSig = ''
  // passes a pass schedules for itself (widths / suppression applied late);
  // a document whose column widths never settle must not paginate forever
  let followUps = 0
  let selfScheduled = false
  let retrigger: string[] = []
  // several reasons in one pass debounce into one follow-up: count passes, not reasons
  // decoration-only re-decisions (justify shrink, float flow) arrive after a
  // pass and re-run it from the changed block: they count against the same
  // cap, or a flip-flopping decision paginates forever
  const followUpAt = (why: string, dirtyIndex: number | null) => {
    retrigger.push(why)
    if (followUps >= MAX_FOLLOW_UP_PASSES) return
    selfScheduled = true
    onUpdate(null, dirtyIndex, true)
  }
  const followUp = (why: string) => followUpAt(why, null)
  let secWidthSig = ''
  let charSpaceSig = ''
  const colWidthPass = newWidthPassState()
  const pmEl = () => {
    if (!editor || editor.isDestroyed) return null
    const pm = editor.view.dom
    return scroller.contains(pm) ? pm : null
  }
  const locate = () => {
    const pm = pmEl()
    if (!pm || slices.length === 0) return
    const pmRect = pm.getBoundingClientRect()
    const scrollRect = scroller.getBoundingClientRect()
    const origin = pmRect.top + mTopPx * factor
    const midScreen = Math.min(scrollRect.top + scrollRect.height / 2, pmRect.bottom)
    // slices use gapless virtual coordinates; subtract the page-gap height above the midpoint
    // (including mid-paragraph inline gaps and repeated-header clone rows, which carry
    // page-repeat-header but not page-gap)
    // page-turn gaps only, like the page frames: a split floating table's
    // in-table gaps count (they are page turns) while its carry spacer does
    // not — the two sums agree past the spacer, and inside the float's pages
    // only the former maps the midpoint onto the page shown there. Its
    // repeated-header clones are float content (the carry covers only the
    // gap bands; the continuation's page starts at the gap's bottom)
    let gapAbove = 0
    for (const gap of pm.querySelectorAll('.page-gap:not(.page-gap-carry), .page-repeat-header')) {
      if (gap.classList.contains('page-repeat-header') && insideFloatTable(gap)) continue
      const r = gap.getBoundingClientRect()
      if (r.top < midScreen) gapAbove += Math.min(r.height, midScreen - r.top)
    }
    const midY = (midScreen - origin - gapAbove) / factor
    // visible-page numbering so the status bar and F9 NUMPAGES agree with the gap widgets
    const current = visiblePageCount(slices, pageAt(slices, midY))
    const total = visiblePageCount(slices)
    setPageInfo((prev) =>
      prev.current === current && prev.total === total ? prev : { current, total },
    )
  }
  let lastPassAt = 0
  let lastPassMs = 0
  let lastBlocks: BlockBox[] = []
  let lastPre: PageSlice[] = []
  let lastOut: SliceOutputs | null = null
  let lastSecSig = ''
  /** top-level child count at the last pass: a streaming pass whose only
   *  trigger is the appended tail (dirty ≥ this) may carry the prefix's
   *  line/row samples; any user edit below the frontier (dirty < this)
   *  disables the carry — a same-height edit would otherwise keep stale
   *  line boxes that the height gate cannot see */
  let lastPassChildCount = 0
  /** first top-level index a transaction touched since the last pass; null once a trigger needs the whole document */
  let dirtyFrom: number | null = null
  let resumePasses = 0
  let resumeReject = ''
  let resumePage = -1
  let resumeDiag: Record<string, unknown> = {}
  /** top-level indices edited since the last pass; null once any other trigger disqualified the fast path */
  let fastEdits: Set<number> | null = new Set()
  let fastPasses = 0
  let fastReject = ''
  const sameBox = (a: BlockBox, b: BlockBox) =>
    a.el === b.el &&
    Math.abs(a.top - b.top) < 0.01 &&
    Math.abs(a.height - b.height) < 0.01 &&
    a.section === b.section &&
    a.docxIndex === b.docxIndex &&
    !!a.floated === !!b.floated &&
    !!a.emptyPara === !!b.emptyPara &&
    (a.spaceBeforePx ?? 0) === (b.spaceBeforePx ?? 0)
  // pages above the first changed block paginate as before: slice again from
  // the page before the one holding that block (keep-with-next and widow
  // rules reach back at most one page), provided that page opens on a block top
  const resumeFor = (
    blocks: BlockBox[],
    secSig: string,
    dirty: number | null,
  ): PassResume | null => {
    const reject = (why: string) => {
      resumeReject = why
      return null
    }
    if (dirty === null) return reject('trigger')
    if (!editor || !lastOut || lastPre.length < 2 || lastBlocks.length === 0) return reject('state')
    if (secSig !== lastSecSig) return reject('sections')
    if (viewMode === 'print' && hasVertical) return reject('layout')
    const n = Math.min(blocks.length, lastBlocks.length)
    let d = 0
    while (d < n && sameBox(blocks[d], lastBlocks[d])) d++
    const geomDiff = d
    const { doc: pmDoc } = editor.state
    let trBlock = -1
    if (dirty < pmDoc.childCount) {
      let pos = 0
      for (let i = 0; i < dirty; i++) pos += pmDoc.child(i).nodeSize
      const el = editor.view.nodeDOM(pos)
      const bi = blocks.findIndex((b) => b.el === el)
      if (bi < 0) return reject('block')
      trBlock = bi
      d = Math.min(d, bi)
    }
    const a = blocks[geomDiff]
    const b = lastBlocks[geomDiff]
    resumeDiag = {
      dirty,
      trBlock,
      geomDiff,
      geomField:
        a && b
          ? (
              [
                'el',
                'top',
                'height',
                'section',
                'docxIndex',
                'floated',
                'emptyPara',
                'spaceBeforePx',
              ] as const
            ).find((f) =>
              f === 'top' || f === 'height'
                ? Math.abs((a[f] ?? 0) - (b[f] ?? 0)) >= 0.01
                : (a[f] ?? null) !== (b[f] ?? null),
            )
          : 'length',
      counts: [blocks.length, lastBlocks.length],
    }
    if (d <= 0) return reject('top')
    if (d >= blocks.length) d = blocks.length - 1
    const dirtyPage = pageAt(lastPre, blocks[d].top + 0.5) - 1
    for (let p = dirtyPage - 1; p > 0; p--) {
      if (!isResumePage(lastPre, p)) continue
      const page = lastPre[p]
      let k = -1
      for (let i = 0; i < d; i++) {
        if (Math.abs(blocks[i].top - page.start) < 0.5) {
          k = i
          break
        }
      }
      if (k < 0 || blocks[k].floated) continue
      // line samples and row boxes of the blocks above are geometry of the
      // unchanged pages: carry them over instead of sampling the DOM again
      for (let i = 0; i < k; i++) {
        const prev = lastBlocks[i]
        if (prev.lineBoxes) blocks[i].lineBoxes = prev.lineBoxes
        if (prev.lineLeadPx !== undefined) blocks[i].lineLeadPx = prev.lineLeadPx
        if (prev.tableRows) blocks[i].tableRows = prev.tableRows
        if (prev.colWraps) blocks[i].colWraps = prev.colWraps
        if (prev.oversizeLineH !== undefined) blocks[i].oversizeLineH = prev.oversizeLineH
      }
      resumePage = p
      return { prevSlices: lastPre, page: p, block: k, prevOut: lastOut }
    }
    return reject('page')
  }
  // a keystroke that leaves its paragraph the same height moves no page
  // boundary: keep the previous slicing instead of re-measuring the document
  const tryFastPass = (edited: Set<number>): boolean => {
    const reject = (why: string) => {
      fastReject = why
      return false
    }
    if (!editor || isPhasedContentPending(editor?.view) || lastBlocks.length === 0)
      return reject('state')
    // column/vAlign placement only translates blocks (heights compare as
    // measured); vertical-text blocks are shown as writing-mode boxes
    if (viewMode === 'print' && hasVertical) return reject('layout')
    const { doc: pmDoc } = editor.state
    const items: FastPassBlock[] = []
    let pos = 0
    let i = 0
    for (const idx of [...edited].sort((a, b) => a - b)) {
      if (idx >= pmDoc.childCount) return reject('index')
      for (; i < idx; i++) pos += pmDoc.child(i).nodeSize
      const el = editor.view.nodeDOM(pos) as HTMLElement | null
      const prev = el ? lastBlocks.find((b) => b.el === el) : undefined
      if (!el || !prev) return reject('block')
      items.push({ el, prev })
    }
    return blocksKeepSlicing(items, slices, factor) || reject('geometry')
  }
  const remeasure = () => {
    if (disposed || editor?.isDestroyed) return
    timer = null
    lastPassAt = performance.now()
    const edited = fastEdits
    fastEdits = new Set()
    const dirty = dirtyFrom
    dirtyFrom = Infinity
    try {
      if (edited && edited.size > 0 && tryFastPass(edited)) {
        fastPasses++
        const dbg = (window as unknown as Record<string, Record<string, unknown>>).__pageDebug
        if (dbg) dbg.fastPasses = fastPasses
        locate()
        return
      }
      if (!edited) fastReject = 'trigger'
      else if (edited.size === 0) fastReject = 'none'
      remeasurePass(dirty)
    } finally {
      lastPassMs = performance.now() - lastPassAt
      // a pass that threw between the add and the pre-setPageGaps remove
      // must not leave the gap widgets hidden
      pmEl()?.classList.remove('measuring-natural')
    }
  }
  const remeasurePass = (dirty: number | null) => {
    const pm = pmEl()
    if (!pm) return
    followUps = selfScheduled ? followUps + 1 : 0
    selfScheduled = false
    retrigger = []
    const tStart = performance.now()
    let tMeasure = 0
    let tSlice = 0
    let sliceIters = 0
    let sliceSplit = ''
    // consecutive anchor-paragraph runs collapse onto their band union before
    // measurement (layout-affecting, idempotent)
    syncAnchorBands(pm, factor, (doc?.parsed.compatibilityMode ?? 0) >= 15)
    // natural-flow measuring state: in-paragraph gap widgets force a line break
    // at the PREVIOUS pass's cut, so measuring with them in layout re-confirms
    // that cut even after decoration-only reflows (justify space-shrink) moved
    // the natural wrap points — a justified page-last line then stayed
    // stretched sparse until an at-boundary edit (r177). Hidden, sampling AND
    // cut-anchor resolution below see the natural wrap; removed before
    // setPageGaps so widget building and later display-state reads (strip
    // alignment, cut overlays, locate) run against the real layout.
    pm.classList.add('measuring-natural')
    // a columned canvas measures + slices in the single-flow measuring state (fillLineBoxes
    // also reads the DOM for line sampling, so it must share the state); display-state DOM
    // reads like gap positioning happen outside the measuring state
    const measured = measureSingleFlow(pm, () => {
      const t0 = performance.now()
      const origin = pm.getBoundingClientRect().top + mTopPx * factor
      const { blocks, totalHeight, floats, sectBreaks } = measureBlocks(pm, origin, factor)
      if (hasVertical)
        for (const b of blocks) if (b.el && !b.floated) b.inlineExtraPx = blockInlineExtraPx(b.el)
      carryStreamedSamples(blocks, lastBlocks, {
        pending: isPhasedContentPending(editor?.view),
        dirty,
        lastPassChildCount,
      })
      tMeasure = performance.now() - t0
      // multi-section: assign blocks to sections by docxIndex; each section has its own content height / forced breaks.
      // liveSections: when a section-break block is deleted, that section merges into the next in real time (effective before saving)
      const secList =
        sections.length > 0 ? liveSections(sections, blocks, sectBreaks, delSectBreaks) : null
      if (secList) assignSections(blocks, secList)
      // the endnote area takes part in page slicing (placed together at the document end; overflows continue on later pages)
      const withEndnotes = appendEndnotesBlock(
        blocks,
        totalHeight,
        endnoteItems,
        FOOTNOTE_SEPARATOR_H,
      )
      // floating boxes below the flow end still need pages to land on; boxes
      // reaching only into the last page's bottom margin stay there (Word
      // draws anchored objects over the margin instead of opening a page)
      const lastSec = secList?.[secList.length - 1]?.settings ?? section
      const flowWithFloats = appendFloatSpillBlock(
        blocks,
        withEndnotes?.totalHeight ?? totalHeight,
        floats,
        lastSec ? twipsToPx(lastSec.marginBottom) : 0,
      )
      const flowH = flowWithFloats ?? withEndnotes?.totalHeight ?? totalHeight
      const hfHs = secList ? hfHeightsOf(secList) : null
      const secSig = secList
        ? secList
            .map((s) => `${s.firstBlockIndex}:${s.lastBlockIndex}:${s.startType ?? ''}`)
            .join('|')
        : ''
      const resume = resumeFor(blocks, secSig, dirty)
      if (resume) resumePasses++
      const t1 = performance.now()
      // rowSplits enables the per-cell row split; the canvas only needs the
      // matching row heights (the preview applies the cell shifts)
      const sliceOut: SliceOutputs = {
        rowFills: [],
        rowSplits: [],
        floatVShifts: [],
        floatFlows: [],
        floatSplits: [],
        oversizeClips: [],
      }
      const s = secList
        ? sliceWithLineSplit(
            blocks,
            colGeomsFor(sectionGeoms(secList, hfHs!)),
            flowH,
            factor,
            blockMetaOf,
            sliceOut,
            resume ?? undefined,
          )
        : sliceWithLineSplit(
            blocks,
            [
              {
                contentHeight: contentH,
                forceBreak: false,
                ...(singleFirstContentH !== undefined
                  ? { firstContentHeight: singleFirstContentH }
                  : {}),
              },
            ],
            flowH,
            factor,
            blockMetaOf,
            sliceOut,
            resume ?? undefined,
          )
      tSlice = performance.now() - t1
      lastPre = sliceOut.preParity ?? []
      lastOut = sliceOut
      lastSecSig = secSig
      sliceIters = sliceOut.iterations ?? 0
      sliceSplit = `${Math.round(sliceOut.fillMs ?? 0)}+${Math.round(sliceOut.sliceRunMs ?? 0)}`
      return {
        blocks,
        secList,
        hfHs,
        s,
        floats,
        rowFills: sliceOut.rowFills ?? [],
        floatVShifts: sliceOut.floatVShifts ?? [],
        floatFlows: sliceOut.floatFlows ?? [],
        floatSplits: sliceOut.floatSplits ?? [],
        oversizeClips: sliceOut.oversizeClips ?? [],
      }
    })
    const {
      blocks,
      secList,
      hfHs,
      floats,
      rowFills,
      floatVShifts,
      floatFlows,
      floatSplits,
      oversizeClips,
    } = measured
    slices = measured.s
    lastBlocks = blocks
    lastPassChildCount = editor?.state.doc.childCount ?? lastPassChildCount
    pageLayoutRef.current = { blocks, slices, sections: secList ?? [] }
    if (mirrorMargins) locateCaretPageRef.current()
    const blockIndex = new BlockIndex(blocks)
    // document-end footer shows the last page's displayed number, not the physical count
    if (slices.length > 0) {
      const lastIdx = slices.length - 1
      const num = secList ? pageNumbers(slices, secList)[lastIdx] : slices.length
      setLastPageNo({
        num,
        text: secList
          ? formatPageNumber(
              num,
              secList[Math.min(slices[lastIdx].section, secList.length - 1)]?.pageNumberFmt,
            )
          : String(num),
      })
    }
    // Auto-refresh TOC page numbers from the fresh slicing, like Word's field
    // update. Gated on dirtyRef — our pagination approximates Word's, so a
    // pristine open keeps the file's numbers. History-exempt: a field result
    // change is not an edit to undo.
    if (editor && dirtyRef.current && slices.length > 0) {
      const nums = secList ? pageNumbers(slices, secList) : slices.map((_, n) => n + 1)
      const byEl = new Map(blocks.filter((b) => b.el).map((b) => [b.el as HTMLElement, b.top]))
      const headings = collectHeadings(editor.state.doc, editor.storage.listNumbering?.styles)
      // formatted with the owning section's pgNumType, like the header/footer numbers
      const displays = headings.map((h) => {
        const dom = editor.view.nodeDOM(h.pos) as HTMLElement | null
        const top = dom ? byEl.get(dom) : undefined
        if (top === undefined) return undefined
        const idx = Math.min(Math.max(pageAt(slices, top + 1), 1), nums.length)
        const fmt = secList?.[Math.min(slices[idx - 1].section, secList.length - 1)]?.pageNumberFmt
        return formatPageNumber(nums[idx - 1] ?? idx, fmt)
      })
      const tr = editor.state.tr
      if (applyTocPageDisplays(editor.state.doc, tr, headings, displays)) {
        tr.setMeta('addToHistory', false)
        editor.view.dispatch(tr)
      }
    }
    // STYLEREF / PAGEREF from this layout (docs-layout-fields.md): display only
    const fields = editor
      ? passLayoutFields({
          view: editor.view,
          blocks,
          slices,
          secList,
          styles: doc?.parsed.styles,
          hfParts: doc?.parsed.hfParts,
          parsedBlocks: doc?.parsed.blocks,
        })
      : NO_LAYOUT_FIELDS
    if (editor) setBodyFieldResults(editor.view, fields)
    setLayoutFields(fields)
    // M4 always-on pagination in the canvas: render page gaps before page-leading blocks
    // (print view only; gaps don't count as content — measureBlocks subtracts them, so
    // slice results are gap-independent and refresh is idempotent)
    let tGapsBuild: number | undefined
    let tSetGaps: number | undefined
    let tCommit: number | undefined
    const tGaps0 = performance.now()
    if (editor) {
      const gaps: PageGapSpec[] = []
      // in-table gap height per split floating table (its anchor paragraph
      // skips the same distance to start beside the last portion)
      const carryGaps = new Map<number, number>()
      const overlayCutAnchors: LineAnchor[] = []
      const lineRectsOf = createLineRectsCache()
      const gapIds = new Set<string>()
      let firstPageFloats: { els: HTMLElement[]; key: string } | undefined
      if (viewMode === 'print' && !readMode) {
        const pmRect = pm.getBoundingClientRect()
        const pageNotes = pageFootnotesOf(blocks, slices)
        // per-page header/footer for the gaps (previous page's footer + next page's
        // header), variant-selected like the pagination preview (first page / odd-even /
        // per-section references), with real page numbers for the '#' marker
        const nums = secList ? pageNumbers(slices, secList) : slices.map((_, n) => n + 1)
        const firsts = sectionFirstPages(slices)
        const parsed = doc.parsed
        // floating shapes (watermarks) must not stack into the strip (mirrors
        // PaginationPreview); they render separately as per-page behind-text images
        // measured and document-derived section lists agree except mid-transition:
        // bridge them by the break paragraph so the strip matches what an edit targets
        const resolveLive = (si: number, kind: 'header' | 'footer', variant: HfView) => {
          const end = secList?.[si]?.lastBlockIndex
          const hsi = end === undefined ? -1 : hfSections.findIndex((s) => s.lastBlockIndex === end)
          return hfResolveAt(hsi >= 0 ? hsi : si, kind, variant)
        }
        const pageHfOf = (
          pageIdx: number,
          kind: 'header' | 'footer',
        ): {
          value: HeaderFooter | null
          images?: HfImage[]
          floats: HfImage[]
          section: number
          variant: HfView
        } => {
          const pageNo = nums[pageIdx]
          // row-anchored logos render inside the strip (off their anchor row), not on the float layer
          const split = (imgs?: HfImage[] | null) => ({
            images: imgs?.filter((img) => !img.floating || hfImageHangsOnPara(img)),
            floats: [
              ...(kind === 'header' && pendingWatermarkImage ? [pendingWatermarkImage] : []),
              ...(imgs?.filter(
                (img) =>
                  img.floating &&
                  !hfImageHangsOnPara(img) &&
                  !(watermarkDirty && (img.wordArt || img.watermark)),
              ) ?? []),
            ],
          })
          const pageSlice = slices[pageIdx]
          const si = secList ? Math.min(pageSlice.section, secList.length - 1) : 0
          const variant: HfView =
            !secList || secList.length <= 1
              ? titlePg && pageIdx === 0
                ? 'first'
                : evenOddHf && pageNo % 2 === 0
                  ? 'even'
                  : 'default'
              : hfVariantOf(secList[si].titlePg, firsts[pageIdx], evenOddHf, pageNo)
          if (pageSlice.parityBlank) return { value: null, floats: [], section: si, variant }
          const resolved = resolveLive(si, kind, variant)
          return { value: resolved.value, ...split(resolved.images), section: si, variant }
        }
        // Like Word there is no variant switcher: a header/footer part is edited on a
        // page that shows it. The edge areas cover page 1's header and the last page's
        // footer; a gap strip for any other (section, variant) pair is kept even while
        // the part is empty so it still has a double-click target (an empty even-page
        // header, a first-page footer on a multi-page document, ...)
        const edgeHeaderHf = slices.length > 0 ? pageHfOf(0, 'header') : null
        const edgeFooterHf = slices.length > 0 ? pageHfOf(slices.length - 1, 'footer') : null
        const gapStripNeeded = (
          gap: ReturnType<typeof pageHfOf>,
          edge: ReturnType<typeof pageHfOf> | null,
        ) =>
          hfHasVisibleContent(gap.value, gap.images) ||
          gap.variant !== edge?.variant ||
          gap.section !== edge.section
        /** page geometry a page's floating header images position against */
        const floatBoxOf = (pageIdx: number): HfFloatBox => {
          const s = secList?.[slices[pageIdx].section]?.settings ?? section
          const hfH = hfHs?.[slices[pageIdx].section] ?? singleHfPx
          const side = pageMargins(s, nums[pageIdx], mirrorMargins)
          return {
            pageW: twipsToPx(s.pageWidth),
            pageH: twipsToPx(s.pageHeight),
            marginLeft: twipsToPx(side.left),
            marginRight: twipsToPx(side.right),
            marginTop: effectiveTopPx(s, hfH.headerPx),
            marginBottom: effectiveBottomPx(s, hfH.footerPx),
            headerDist: twipsToPx(s.headerDist ?? 720),
            sectMarginTop: twipsToPx(s.marginTop),
            sectMarginBottom: twipsToPx(s.marginBottom),
            paperX: pageLeftOf(s),
            hostLeft: twipsToPx(s.marginLeft),
          }
        }
        const pageNoTextOf = (pageIdx: number) =>
          formatPageNumber(
            nums[pageIdx],
            secList?.[Math.min(slices[pageIdx].section, secList.length - 1)]?.pageNumberFmt,
          )
        const hfSig = (v: HeaderFooter | null | undefined) =>
          v ? `${v.text}·${v.pageNumber ? 1 : 0}·${v.paras?.length ?? 0}` : ''
        // this page's field results baked into a strip (STYLEREF)
        const hfFieldSig = (v: HeaderFooter | null | undefined, pageIdx: number) =>
          (v?.paras ?? [])
            .flatMap((p) => p.runs)
            .map((r) => (r.instrField ? (fields.hfField(r.instrField, pageIdx) ?? '') : ''))
            .join('')
        // identity + placement of floating header images: widget keys must change
        // when the watermark image or its position changes, not just its count
        // (dataUrl hashed over the edges only — enough to tell images apart
        // without walking megabytes of base64 per page per rebuild)
        const floatSig = (imgs: HfImage[]) =>
          imgs
            .map(
              (f) =>
                `${f.dataUrl.length}:${hashStr(f.dataUrl.slice(0, 1024) + f.dataUrl.slice(-1024))}:${f.posXPx ?? f.posH ?? ''}:${f.posYPx ?? f.posV ?? ''}:${f.posHRel ?? ''}${f.posVRel ?? ''}:${f.widthPx ?? ''}x${f.heightPx ?? ''}${f.washout ? ':w' : ''}${f.rotationDeg ? `:r${f.rotationDeg}` : ''}${f.wordArt ? `:t${f.wordArt.text}` : ''}`,
            )
            .join('|')
        const visiblePages = visiblePageCount(slices)
        const canvasPaperW = pmRect.width / factor
        const canvasSet = secList?.[0]?.settings ?? section
        const canvasContentWPx = canvasSet
          ? twipsToPx(canvasSet.pageWidth - canvasSet.marginLeft - canvasSet.marginRight)
          : 0
        // mirrored documents pin the strips too: even pages read the swapped margins
        const mixedWidths =
          mixedPaper ||
          mirrorMargins ||
          (canvasSet != null &&
            (secList ?? []).some(
              (s) =>
                Math.abs(
                  twipsToPx(s.settings.pageWidth - s.settings.marginLeft - s.settings.marginRight) -
                    canvasContentWPx,
                ) > 0.5,
            ))
        // equal-width docs: strip centered, clamped to the canvas paper. Differing-width
        // docs: strip gets its section's width and is aligned to the body blocks' left
        // edge afterwards by measurement (alignGapHfStrips) — gap-box origins vary per
        // gap kind, so no static left works here
        const sizeGapHf = (el: HTMLElement, box: { contentWidth: number }) => {
          if (mixedWidths) {
            el.style.width = `${box.contentWidth}px`
            el.style.left = '0px'
            el.style.transform = 'none'
          } else {
            el.style.width = `${Math.min(box.contentWidth, canvasPaperW)}px`
          }
        }
        // page x of a gap strip's left edge, mirroring sizeGapHf (centered, or on the body's left margin)
        const gapStripLeft = (
          set: SectionSettings,
          box: { contentWidth: number },
          pageIdx: number,
        ) =>
          mixedWidths
            ? twipsToPx(pageMargins(set, nums[pageIdx], mirrorMargins).left)
            : (canvasPaperW - Math.min(box.contentWidth, canvasPaperW)) / 2
        // paper x of a page's body left edge: its section's page offset plus the
        // page's own (mirrored) left margin
        const bodyLeftOf = (set: SectionSettings, pageIdx: number) =>
          pageLeftOf(set) + twipsToPx(pageMargins(set, nums[pageIdx], mirrorMargins).left)
        // strip geometry baked in at creation (sizeGapHf, --hf-ml): the gap key's
        // mKey carries the NEXT section's side margins only, while the footer strip
        // is sized and inset by the PREVIOUS section — a left-margin edit on that
        // section alone must not reuse the old footer widget at its stale inset
        const stripGeomSig = (set: typeof canvasSet, pageIdx: number) => {
          if (!set) return ''
          const b = sectionPageBox(set)
          return [bodyLeftOf(set, pageIdx), b.contentWidth, b.headerDist, b.footerDist]
            .map((v) => v.toFixed(1))
            .join(',')
        }
        slices.slice(1).forEach((slice, k) => {
          // a same-start predecessor that is zero-height is a deliberate blank page
          // (leading/double w:br, even/odd parity): it needs its own gap band so the
          // blank sheet paints (pad below covers its full paper height); other
          // same-start duplicates draw only one band
          if (slice.start === slices[k].start && slices[k].end > slices[k].start) return
          // gap = previous page's (its section's) bottom margin + inter-page band + this page's (its section's) top margin
          const prevSec = secList?.[slices[k].section]?.settings ?? section
          const nextSec = secList?.[slice.section]?.settings ?? section
          // effective margins after header/footer push-down (an over-tall header pushes
          // the body down); a titlePg section's first page uses the first-page variant's
          // heights so the gap band matches the slice capacity (firstContentHeight)
          const hfOfPage = (idx: number): { headerPx: number; footerPx: number } => {
            const h = hfHs?.[slices[idx].section] ?? singleHfPx
            return firsts[idx]
              ? {
                  headerPx: h.firstHeaderPx ?? h.headerPx,
                  footerPx: h.firstFooterPx ?? h.footerPx,
                }
              : h
          }
          const nextHf = hfOfPage(k + 1)
          const prevHf = hfOfPage(k)
          const metrics = {
            marginTop: effectiveTopPx(nextSec, nextHf.headerPx),
            marginBottom: effectiveBottomPx(prevSec, prevHf.footerPx),
            marginLeft: twipsToPx(nextSec.marginLeft),
            marginRight: twipsToPx(nextSec.marginRight),
            // header/footer strip inset on the paper (alignGapHfStrips): survives
            // the inline/in-cell gaps below overriding marginLeft/Right with the host
            // block's paper offset (which folds in paragraph indents and cell positions)
            sectionMarginLeft: bodyLeftOf(nextSec, k + 1),
            sectionMarginRight: twipsToPx(nextSec.marginRight),
            sectionMarginTop: twipsToPx(nextSec.marginTop),
            ...(mixedPaper
              ? { pageLeft: pageLeftOf(nextSec), pageWidth: twipsToPx(nextSec.pageWidth) }
              : {}),
          }
          // a page ended early (explicit break / section break / keepNext) leaves unused
          // content height; pad the gap so the canvas paints the full paper height and the
          // footer stays at the paper bottom. Multi-column pages use the engine's
          // physical height and pull the gap up over the vacated stacked space.
          const prevContentH =
            twipsToPx(prevSec.pageHeight) -
            effectiveTopPx(prevSec, prevHf.headerPx) -
            metrics.marginBottom
          const used = slices[k].end - slices[k].start + (slices[k].repeatHeader?.height ?? 0)
          const items = pageNotes[k] ?? []
          const fnH =
            items.length > 0 ? items.reduce((s, n) => s + n.height, 0) + FOOTNOTE_SEPARATOR_H : 0
          const physUsed = slices[k].regions ? (slices[k].physHeight ?? used) : used
          const remaining = Math.max(0, prevContentH - physUsed)
          const pullUp = Math.max(0, used - physUsed)
          // used excludes the reserved footnote height (footnoteExtraPx inflates capacity
          // bookkeeping, not DOM coordinates), and the notes area already extends the gap
          // by fnH: pad covers only the rest of the shortfall
          const pad = Math.max(0, Math.round(remaining - fnH))
          // previous page's footer (bottom-margin band) + next page's header (top-margin
          // band), so the canvas shows headers/footers on every page like Word
          const gapFooter = pageHfOf(k, 'footer')
          const gapHeader = pageHfOf(k + 1, 'header')
          const hfEls: HTMLElement[] = []
          if (!slices[k].parityBlank && gapStripNeeded(gapFooter, edgeFooterHf)) {
            const box = sectionPageBox(prevSec)
            const el = makeGapHfEl({
              kind: 'footer',
              value: gapFooter.value ?? { text: '' },
              images: gapFooter.images,
              pageNo: pageNoTextOf(k),
              pageTotal: visiblePages,
              geom: { ...hfStripGeom(prevSec), stripLeft: gapStripLeft(prevSec, box, k) },
              fieldText: (instr) => fields.hfField(instr, k),
            })
            Object.assign(el.dataset, {
              hfKind: 'footer',
              hfSection: String(gapFooter.section),
              hfVariant: gapFooter.variant,
              hfPageIdx: String(k),
              hfPage: pageNoTextOf(k),
              hfTotal: String(visiblePages),
            })
            el.style.top = 'auto'
            el.style.bottom = `${GAP_BAND + metrics.marginTop + box.footerDist}px`
            sizeGapHf(el, box)
            // the footer belongs to the page ABOVE the gap: its own section's
            // left margin, not the next section's (alignGapHfStrips)
            el.style.setProperty('--hf-ml', `${bodyLeftOf(prevSec, k)}px`)
            hfEls.push(el)
          }
          if (!slices[k + 1].parityBlank && gapStripNeeded(gapHeader, edgeHeaderHf)) {
            const box = sectionPageBox(nextSec)
            // the strip cannot start below the body top: a top margin under headerDist pins it higher
            const headerStripTop = Math.min(box.headerDist, metrics.marginTop)
            const el = makeGapHfEl({
              kind: 'header',
              value: gapHeader.value ?? { text: '' },
              images: gapHeader.images,
              pageNo: pageNoTextOf(k + 1),
              pageTotal: visiblePages,
              fieldText: (instr) => fields.hfField(instr, k + 1),
              geom: {
                ...hfStripGeom(nextSec),
                headerStripTop,
                stripLeft: gapStripLeft(nextSec, box, k + 1),
              },
            })
            Object.assign(el.dataset, {
              hfKind: 'header',
              hfSection: String(gapHeader.section),
              hfVariant: gapHeader.variant,
              hfPageIdx: String(k + 1),
              hfPage: pageNoTextOf(k + 1),
              hfTotal: String(visiblePages),
            })
            el.style.bottom = 'auto'
            el.style.top = `calc(100% - ${metrics.marginTop - headerStripTop}px)`
            sizeGapHf(el, box)
            el.style.setProperty('--hf-ml', `${bodyLeftOf(nextSec, k + 1)}px`)
            hfEls.push(el)
          }
          // next page's floating header images (picture watermarks): behind-text,
          // positioned from that page's origin (the gap's bottom edge is marginTop
          // above it), like PaginationPreview's per-page watermark layer
          for (const img of gapHeader.floats) {
            hfEls.push(makeHfFloatImgEl(img, floatBoxOf(k + 1), 'gap'))
          }
          const hfProps =
            hfEls.length > 0
              ? {
                  hfEls,
                  // key must cover everything baked into the widgets (both pages'
                  // formatted numbers + total count, both sections' strip geometry,
                  // and the (section, variant) each strip edits — a Different First
                  // Page / Odd & Even toggle can swap the variant behind identical
                  // text), or stale PAGE/NUMPAGES / strip insets / edit targets
                  // survive reuse
                  hfKey: `${pageNoTextOf(k)}·${pageNoTextOf(k + 1)}·${visiblePages}·${gapFooter.section}${gapFooter.variant[0]}·${gapHeader.section}${gapHeader.variant[0]}·${hfSig(gapFooter.value)}·${hfSig(gapHeader.value)}·${hfFieldSig(gapFooter.value, k)}·${hfFieldSig(gapHeader.value, k + 1)}·f${floatSig(gapHeader.floats)}·g${mixedWidths ? 1 : 0}:${stripGeomSig(prevSec, k)}:${stripGeomSig(nextSec, k + 1)}`,
                }
              : {}
          // previous page's footnotes: rendered into the top of the gap (page-bottom area), with the gap enlarged by the reserved height.
          // in-table gaps carry no footnote area (absolute positioning inside a table-row is unreliable); footnotes stay in the end-of-document list
          let notes: HTMLElement | undefined
          let notesKey: string | undefined
          let notesMetrics = metrics
          if (items.length > 0) {
            const contentW = twipsToPx(prevSec.pageWidth - prevSec.marginLeft - prevSec.marginRight)
            const notesLeft = bodyLeftOf(prevSec, k)
            notes = makeGapNotesEl(
              items,
              notesLeft,
              contentW,
              fnH,
              footnoteLineHeightPx(prevSec.docGrid),
              (id) => editNote('footnote', id),
            )
            notesKey = `${getLang()}:${Math.round(fnH)}:${notesLeft.toFixed(1)}:${items.map((n) => `${n.no}${n.text}`).join('|')}`
            notesMetrics = { ...metrics, marginBottom: metrics.marginBottom + fnH }
          }
          const markShown = () => items.forEach((n) => gapIds.add(n.id))
          // split floating table: the boundary is one of its row cuts, so the
          // page turn is an in-table gap of the float; the anchor paragraph
          // below it shares that top and must not take a block gap
          const fsplit = floatSplits.find((f) =>
            f.cutYs.some((y) => Math.abs(y - slice.start) < 0.5),
          )
          const fsBlock = fsplit
            ? blocks[blockIndex.firstAtTop(fsplit.blockTop, (bb) => !!bb.el && !!bb.floatTable)]
            : undefined
          const i = fsBlock ? -1 : blockIndex.firstAtTop(slice.start)
          if (i >= 0 && blocks[i].el) {
            // footnotes sit at the paper bottom (Word): shift past the padding
            if (notes && pad > 0) notes.style.top = `${5 + pad}px`
            gaps.push({
              el: blocks[i].el!,
              boundaryY: slice.start,
              metrics:
                pad > 0
                  ? { ...notesMetrics, marginBottom: notesMetrics.marginBottom + pad }
                  : notesMetrics,
              ...(pullUp > 0.5 ? { pullUp } : {}),
              ...(blocks[i].breakBefore || (i > 0 && blocks[i - 1].breakAfter)
                ? { suppressLeadMt: true }
                : {}),
              ...(notes ? { notes, notesKey } : {}),
              ...hfProps,
            })
            markShown()
            return
          }
          // mid-paragraph page break (line-level cut point): insert an inline gap at the broken line. In-table cut points are not decorated yet
          const b = fsBlock ?? blockIndex.containing(slice.start, (bb) => !!bb.el)
          if (!b?.el) {
            // deliberate trailing blank page (document ends with a page break): no
            // anchor block exists — hang the gap at the document end so the blank
            // sheet paints (min-height extension below covers its paper height)
            if (k + 2 === slices.length) {
              gaps.push({
                pos: editor.state.doc.content.size,
                kind: 'inline',
                boundaryY: slice.start,
                metrics:
                  pad > 0
                    ? { ...notesMetrics, marginBottom: notesMetrics.marginBottom + pad }
                    : notesMetrics,
                ...(pullUp > 0.5 ? { pullUp } : {}),
                ...hfProps,
              })
              markShown()
            }
            return
          }
          // block-relative Y of the cut (a shifted float's rows start at its --tblp-dy)
          const cutOff = slice.start - b.top - (b.spaceBeforePx ?? 0) - (fsBlock ? fsplit!.dyPx : 0)
          if (b.el.querySelector('tr')) {
            // in-table cut point: insert an in-table gap row (display:table-row widget)
            // before the broken row (next page's first row). Positioning must subtract the
            // gap's own height: a tr's DOM offset includes in-table gaps above it, so
            // subtract them before comparing with the slice's gapless virtual coordinates
            const gapRects = Array.from(b.el.querySelectorAll('.page-gap-inline')).map((g) =>
              g.getBoundingClientRect(),
            )
            const elTop = b.el.getBoundingClientRect().top
            let matched = false
            let cutRow: Element | null = null
            for (const tr of Array.from(b.el.querySelectorAll('tr')).filter(
              (r) => !r.closest('.doc-nested-table') && !r.classList.contains('page-repeat-header'),
            )) {
              const trTop = tr.getBoundingClientRect().top
              const gapsAbove = gapRects.reduce((s, g) => (g.top <= trTop ? s + g.height : s), 0)
              const off = (trTop - elTop - gapsAbove) / factor
              // last real row starting at/above the cut = the row the cut falls inside
              if (!tr.classList.contains('page-gap') && off <= cutOff + 0.5) cutRow = tr
              if (Math.abs(off - cutOff) < 1.5) {
                matched = true
                try {
                  const $pos = editor.view.state.doc.resolve(editor.view.posAtDOM(tr, 0))
                  // w:tblHeader repetition: the engine reserved slice.repeatHeader.height
                  // at the top of this page's column, so cloning the source header rows
                  // below the gap fills exactly that space. Clones are decorations —
                  // page-gap-inline keeps them out of the virtual coordinates.
                  let repeatHeaderEls: HTMLElement[] | undefined
                  if (slice.repeatHeader) {
                    const tableEl = tr.closest('table')
                    const srcRows = tableEl
                      ? (Array.from(tableEl.querySelectorAll(':scope > tbody > tr')).filter(
                          (r) =>
                            !r.classList.contains('page-gap') &&
                            !r.classList.contains('page-repeat-header'),
                        ) as HTMLElement[])
                      : []
                    const els: HTMLElement[] = []
                    let acc = 0
                    for (const row of srcRows) {
                      if (acc >= slice.repeatHeader.height - 1.5) break
                      const clone = row.cloneNode(true) as HTMLElement
                      clone.classList.add('page-gap-inline', 'page-repeat-header')
                      clone.setAttribute('contenteditable', 'false')
                      els.push(clone)
                      acc += row.getBoundingClientRect().height / factor
                    }
                    if (els.length > 0) repeatHeaderEls = els
                  }
                  // the spanning gap cell must cover exactly the table's column
                  // grid: a wider colSpan adds phantom columns, which collapses
                  // colgroup-less fixed-layout tables to ~1px columns (makeGapEl)
                  const gridCols = Math.max(
                    1,
                    ...Array.from(
                      tr
                        .closest('table')
                        ?.querySelectorAll<HTMLTableRowElement>(':scope > tbody > tr') ?? [],
                    )
                      .filter(
                        (r) =>
                          !r.classList.contains('page-gap') &&
                          !r.classList.contains('page-repeat-header'),
                      )
                      .map((r) => Array.from(r.cells).reduce((s, c) => s + c.colSpan, 0)),
                  )
                  for (let d = $pos.depth; d > 0; d--) {
                    if ($pos.node(d).type.name === 'docTableRow') {
                      // no notes area in table gaps: pad the full remainder
                      const tablePad = Math.round(remaining)
                      gaps.push({
                        pos: $pos.before(d),
                        kind: 'table',
                        cols: gridCols,
                        boundaryY: slice.start,
                        metrics:
                          tablePad > 0
                            ? { ...metrics, marginBottom: metrics.marginBottom + tablePad }
                            : metrics,
                        ...hfProps,
                        ...(repeatHeaderEls
                          ? {
                              repeatHeaderEls,
                              // content signature: header edits with unchanged height
                              // must still rebuild the widgets (same rule as hfKey)
                              repeatHeaderKey: `${repeatHeaderEls.length}-${Math.round(slice.repeatHeader!.height)}-${hashStr(repeatHeaderEls.map((e) => e.innerHTML).join('§'))}`,
                            }
                          : {}),
                      })
                      if (fsplit) {
                        const gapH = metrics.marginBottom + tablePad + GAP_BAND + metrics.marginTop
                        carryGaps.set(fsplit.blockTop, (carryGaps.get(fsplit.blockTop) ?? 0) + gapH)
                      }
                      break
                    }
                  }
                } catch {
                  /* if posAtDOM fails, skip decorating this round */
                }
                break
              }
            }
            if (!matched) {
              // in-row cut point (page break between a cell's lines): anchor at the first line after it
              const anchor = nextLineAnchor(b.el, cutOff, factor, lineRectsOf)
              if (anchor == null) return
              // anchors inside the read-only nested-table NodeView have no distinct PM
              // position (posAtDOM collapses them all to the node start): overlay markers
              if (anchorElement(anchor)?.closest('.doc-nested-table')) {
                overlayCutAnchors.push(anchor)
                return
              }
              const pos = posFromAnchor(editor.view, anchor)
              if (pos == null) return
              const cutCell = singleCutCell(cutRow, anchor)
              if (cutCell) {
                // single-column row: insert a real inline gap band; bleed to the paper
                // edges from the anchor's block (the widget's containing block)
                const r = (
                  anchorElement(anchor)?.closest('td > *, th > *') ?? cutCell
                ).getBoundingClientRect()
                gaps.push({
                  pos,
                  kind: 'cell',
                  boundaryY: slice.start,
                  metrics: {
                    ...metrics,
                    // rect offsets from the paper edge already include the page margins
                    marginLeft: (r.left - pmRect.left) / factor - pageLeftOf(nextSec),
                    marginRight: (pmRect.right - r.right) / factor - pageLeftOf(nextSec),
                  },
                  ...(pullUp > 0.5 ? { pullUp } : {}),
                  ...hfProps,
                })
              } else {
                // multi-cell row: keep the zero-height dashed marker (no hfProps — it can't host header/footer strips)
                gaps.push({ pos, kind: 'cut', metrics })
              }
            }
            return
          }
          // fallback: font-load reflow can leave lineStartAnchor's exact-offset match
          // just outside tolerance; the first line after the cut still gets the gap
          const anchor =
            lineStartAnchor(b.el, cutOff, factor, lineRectsOf) ??
            nextLineAnchor(b.el, cutOff, factor, lineRectsOf)
          const pos = anchor ? posFromAnchor(editor.view, anchor) : undefined
          if (pos == null) {
            console.warn('[pagination] no line anchor at page boundary', slice.start)
            return
          }
          // fold the block's offset from the paper edge (page margin + indent) into negative margins so the gap spans exactly the paper width
          const elRect = b.el.getBoundingClientRect()
          gaps.push({
            pos,
            boundaryY: slice.start,
            metrics: {
              ...notesMetrics,
              marginLeft: (elRect.left - pmRect.left) / factor - pageLeftOf(nextSec),
              marginRight: (pmRect.right - elRect.right) / factor - pageLeftOf(nextSec),
            },
            ...(pullUp > 0.5 ? { pullUp } : {}),
            ...(notes ? { notes, notesKey } : {}),
            ...hfProps,
          })
          markShown()
        })
        // first page has no gap widget; its floating header images ride a
        // dedicated zero-height widget at the document start
        if (slices.length > 0) {
          const floats = pageHfOf(0, 'header').floats
          if (floats.length > 0) {
            const box = floatBoxOf(0)
            firstPageFloats = {
              els: floats.map((img) => makeHfFloatImgEl(img, box, 'lead')),
              key: `${floatSig(floats)}·${Math.round(box.pageW)}x${Math.round(box.pageH)}·${Math.round(box.marginLeft)}·${Math.round(box.hostLeft ?? 0)}·${Math.round(box.marginTop)}·${Math.round(box.sectMarginTop)}·${Math.round(box.paperX ?? 0)}`,
            }
          }
        }
        // silently dropped boundaries merge two pages into one giant page — surface them
        const boundaries = slices.slice(1).filter((s, k) => s.start !== slices[k].start).length
        if (gaps.length + overlayCutAnchors.length !== boundaries)
          console.warn(
            `[pagination] ${gaps.length + overlayCutAnchors.length} page gaps built for ${boundaries} boundaries`,
          )
        // TOC page numbers: the file's cached PAGEREF results are stale (generators
        // write them against a layout that never matches; Word silently refreshes on
        // open, we never write back). Backfill the display from the live layout —
        // DOM-only, inside contenteditable=false subtrees the save path never reads.
        const tocLines = pm.querySelectorAll<HTMLElement>('.doc-toc-line[data-toc-anchor]')
        if (tocLines.length > 0) {
          const anchorIdx = new Map<string, number>()
          for (const b of parsed.blocks) {
            if (b.docxIndex == null) continue
            for (const a of b.hiddenBookmarks ?? []) anchorIdx.set(a, b.docxIndex)
            // passthrough blocks (SEQ captions a table of figures points at) keep
            // their bookmarks in the original XML only (docs-layout-fields.md)
            if (!b.hiddenBookmarks?.length && b.originalXml?.includes('w:bookmarkStart')) {
              for (const m of b.originalXml.matchAll(BOOKMARK_NAME_RE)) {
                if (!anchorIdx.has(m[1])) anchorIdx.set(m[1], b.docxIndex)
              }
            }
          }
          const topByIdx = new Map<number, number>()
          for (const b of blocks) {
            if (b.docxIndex != null) topByIdx.set(b.docxIndex, b.top)
          }
          for (const el of tocLines) {
            const idx = anchorIdx.get(el.getAttribute('data-toc-anchor') ?? '')
            const top = idx === undefined ? undefined : topByIdx.get(idx)
            if (top === undefined) continue
            const pageEl = el.querySelector('.doc-toc-page')
            // pageAt is 1-based; pageNoTextOf indexes nums/slices 0-based
            const pageIdx = Math.max(0, Math.min(pageAt(slices, top + 1) - 1, slices.length - 1))
            if (pageEl && slices.length > 0) pageEl.textContent = pageNoTextOf(pageIdx)
          }
        }
      }
      tGapsBuild = performance.now() - tGaps0
      const tSet0 = performance.now()
      const syncMs: Array<[string, number]> = []
      let tStage = tSet0
      const stage = (name: string) => {
        const now = performance.now()
        syncMs.push([name, Math.round(now - tStage)])
        tStage = now
      }
      const layoutBatch = new LayoutBatch(editor.view)
      // split declared-height rows: resolve the engine's target heights to tr elements
      const rowFillEls: Array<{ el: Element; targetPx: number; extraPx?: number }> = []
      for (const f of rowFills) {
        const b = blocks[blockIndex.firstAtTop(f.blockTop, (bb) => !!bb.tableRows)]
        if (!b?.el) continue
        const trs = Array.from(b.el.querySelectorAll('tr')).filter(
          (tr) =>
            !tr.closest('.doc-nested-table') &&
            !tr.classList.contains('page-gap') &&
            !tr.classList.contains('page-repeat-header'),
        )
        const tr = trs[f.row]
        if (tr)
          rowFillEls.push({
            el: tr,
            targetPx: f.targetPx,
            ...(f.extraPx ? { extraPx: f.extraPx } : {}),
          })
      }
      setRowFills(editor.view, rowFillEls, layoutBatch)
      stage('rowFills')
      // oversized single-line blocks: resolve the engine's page-bottom clips to their elements
      const oversizeEls: Array<{ el: HTMLElement; clipPx: number }> = []
      for (const c of oversizeClips) {
        const b = blocks[blockIndex.firstAtTop(c.blockTop, (bb) => bb.oversizeLineH !== undefined)]
        if (b?.el) oversizeEls.push({ el: b.el, clipPx: c.clipPx })
      }
      setOversizeClips(editor.view, oversizeEls)
      stage('oversize')
      // page/margin-anchored floated tables: resolve the engine's Y shifts to table elements
      const floatVEls: Array<{
        el: Element
        dyPx: number
        flow?: boolean
        carryPx?: number
      }> = []
      // blocks by rounded top: a scan per shift was floats × blocks on picture-heavy
      // documents; the first match in document order wins, as the scan did
      const blockAtTop = (pred: (b: BlockBox) => boolean) => {
        const byTop = new Map<number, Array<{ i: number; bb: BlockBox }>>()
        blocks.forEach((bb, i) => {
          if (!pred(bb)) return
          const k = Math.round(bb.top)
          const list = byTop.get(k)
          if (list) list.push({ i, bb })
          else byTop.set(k, [{ i, bb }])
        })
        return (top: number): BlockBox | undefined => {
          const k = Math.round(top)
          let hit: { i: number; bb: BlockBox } | undefined
          for (const kk of [k - 1, k, k + 1]) {
            const c = byTop.get(kk)?.find((e) => Math.abs(e.bb.top - top) < 0.5)
            if (c && (!hit || c.i < hit.i)) hit = c
          }
          return hit?.bb
        }
      }
      const pageRelBlockAt = blockAtTop((bb) => bb.pageRelVyPx !== undefined)
      for (const f of floatVShifts) {
        const b = pageRelBlockAt(f.blockTop)
        if (b?.el) floatVEls.push({ el: b.el, dyPx: f.dyPx })
      }
      const floatTableAt = blockAtTop((bb) => Boolean(bb.floatTable))
      for (const f of floatFlows) {
        const b = floatTableAt(f.blockTop)
        if (b?.el) floatVEls.push({ el: b.el, dyPx: 0, flow: true })
      }
      // split floating table: its anchor paragraph (the next block) starts
      // beside the last portion — a flow spacer carries it past the earlier
      // portions, a gap-sized spacer past the table's in-table gaps
      for (const f of floatSplits) {
        const bi = blockIndex.firstAtTop(f.blockTop, (bb) => !!bb.el && !!bb.floatTable)
        const anchor = bi >= 0 ? blocks[bi + 1] : undefined
        if (!anchor?.el || anchor.floated) continue
        const carry = f.blockTop + f.carryPx - (anchor.top - (anchor.carryAppliedPx ?? 0))
        if (carry > 0.5) floatVEls.push({ el: anchor.el, dyPx: 0, carryPx: carry })
        const gapPx = carryGaps.get(f.blockTop) ?? 0
        if (gapPx > 0.5)
          gaps.push({
            el: anchor.el,
            carryPx: gapPx,
            metrics: { marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 },
          })
      }
      setFloatVShifts(editor.view, floatVEls, layoutBatch)
      stage('floatV')
      pm.classList.remove('measuring-natural')
      setPageGaps(editor.view, gaps, firstPageFloats, layoutBatch)
      stage('pageGaps')
      // mixed-column canvas: paint the engine's regions via per-block width/translate decorations
      const colSpecs =
        viewMode === 'print' && !readMode && colMode === 'mixed' && secList
          ? columnLayoutSpecs(blocks, slices, secList)
          : []
      // unequal columns: a block's width follows the column it lands in,
      // which follows its measured height — one more pass per change, and a
      // block ping-ponging between columns is pinned to its narrower width
      const colGranted = widthPassGate(colWidthPass, colSpecs)
      // sectPr w:vAlign pages ride the same visual-translate channel
      const vaSpecs =
        viewMode === 'print' && !readMode && secList && hfHs
          ? vAlignShiftSpecs(blocks, slices, secList, sectionGeoms(secList, hfHs))
          : []
      // sections whose content width differs from the canvas section: per-block wrap widths
      const secWSpecs =
        viewMode === 'print' && !readMode && secList && hfHs
          ? sectionWidthSpecs(blocks, secList, sectionGeoms(secList, hfHs), paperWPx)
          : []
      // sections disagreeing on the typed docGrid pitch: per-block pitch vars
      const gridSpecs =
        viewMode === 'print' && !readMode && secList ? sectionGridPitchSpecs(blocks, secList) : []
      // sections disagreeing on the docGrid charSpace delta: per-block letter-spacing vars
      const charSpecs =
        viewMode === 'print' && !readMode && secList ? sectionCharSpaceSpecs(blocks, secList) : []
      // sections disagreeing on the top margin: per-block --doc-margin-top for page-relative anchors
      const topSpecs =
        viewMode === 'print' && !readMode && secList ? sectionTopMarginSpecs(blocks, secList) : []
      // w:mirrorMargins: even pages translate onto the swapped text column
      const mirrorSpecs =
        viewMode === 'print' && !readMode && mirrorMargins
          ? mirrorMarginSpecs(
              blocks,
              slices,
              secList ?? [],
              section,
              secList ? pageNumbers(slices, secList) : slices.map((_, n) => n + 1),
            )
          : []
      // sectPr w:textDirection sections: writing-mode boxes placed sideways (width wins)
      const vertSpecs =
        viewMode === 'print' && !readMode && secList && hfHs
          ? verticalTextSpecs(blocks, slices, secList, sectionGeoms(secList, hfHs))
          : []
      // one spec per block: mixed-column placement wins the width, translates add up
      const specLists = [
        gridSpecs,
        charSpecs,
        topSpecs,
        secWSpecs,
        mirrorSpecs,
        colSpecs,
        vaSpecs,
        vertSpecs,
      ].filter((l) => l.length > 0)
      let layoutSpecs = specLists.flat()
      if (specLists.length > 1) {
        const mergedSpecs = new Map<HTMLElement, ColumnBlockPlacement>()
        for (const s of layoutSpecs) {
          const prev = mergedSpecs.get(s.el)
          mergedSpecs.set(
            s.el,
            prev ? { ...prev, ...s, dx: prev.dx + s.dx, dy: prev.dy + s.dy } : s,
          )
        }
        layoutSpecs = [...mergedSpecs.values()]
      }
      setColumnLayout(editor.view, layoutSpecs, layoutBatch)
      stage('columnLayout')
      const tCommit0 = performance.now()
      layoutBatch.commit()
      tCommit = performance.now() - tCommit0
      stage('commit')
      // in-table gap bands live in the spanning cell's coordinate space:
      // re-anchor them to the paper before the strips are measured/aligned
      alignTableGapFills(pm, factor)
      stage('tableGapFills')
      if ((secWSpecs.length > 0 || mirrorMargins) && section) {
        const cSet = secList?.[0]?.settings ?? section
        alignGapHfStrips(pm, pageLeftOf(cSet) + twipsToPx(cSet.marginLeft), factor)
      }
      stage('hfStrips')
      // after setPageGaps: widget insertion is synchronous, so anchor rects are final
      syncFloatShifts(
        pm,
        floats,
        pm.getBoundingClientRect().top + mTopPx * factor,
        factor,
        mTopPx - twipsToPx((sections[0]?.settings ?? section)?.marginTop ?? 0),
      )
      stage('floatShifts')
      // Word keeps anchored objects on the page: cell boxes lifted past the
      // paper top by a negative anchor offset are pushed back down
      clampCellBoxTops(pm, pm.getBoundingClientRect().top, factor)
      clampCellImageTops(pm, factor)
      stage('clampCells')
      syncCutOverlays((pm.closest('.page-wrap') as HTMLElement) ?? pm, overlayCutAnchors, factor)
      stage('cutOverlays')
      {
        // page border (w:pgBorders): per-page overlay boxes (w:display can
        // exclude pages; the border must not run through the page gaps)
        const pbSec = secList?.[0]?.settings ?? section
        const borderStyle = pbSec ? pageBorderStyleOf(pbSec) : null
        const wrapEl = (pm.closest('.page-wrap') as HTMLElement) ?? pm
        const firstFrame = pbSec
          ? { left: pageLeftOf(pbSec), width: twipsToPx(pbSec.pageWidth) }
          : undefined
        syncPageBorders(wrapEl, borderStyle, factor, firstFrame)
        syncColumnSeparators(
          wrapEl,
          slices,
          secList ?? [],
          sectionGeoms(secList ?? [], hfHs ?? undefined),
          factor,
        )
        stage('pageBorders')
        syncLineNumbers(wrapEl, pm, blocks, secList ?? [], factor, blockMetaOf, firstFrame)
        stage('lineNumbers')
        // differing-width documents paint one sheet per page (the shared paper is transparent)
        syncPageSheets(
          wrapEl,
          factor,
          mixedPaper && viewMode === 'print' && !readMode ? (firstFrame ?? null) : null,
        )
      }
      syncMarginAnnotations(
        (pm.closest('.page-wrap') as HTMLElement) ?? pm,
        pm,
        comments,
        factor,
        doc.parsed.blocks,
        editor.view,
        marginHandlersRef.current,
      )
      stage('sheets+annotations')
      tSetGaps = performance.now() - tSet0
      // suppression collapses the DOM after this pass sliced; one follow-up remeasure re-syncs (sig goes stable, no loop)
      const sig = gaps.reduce((s, g, n) => (g.suppressLeadMt ? `${s},${n}` : s), '')
      if (sig !== suppressSig) {
        suppressSig = sig
        followUp('suppress')
      }
      // freshly applied wrap widths (section widths, unequal column widths,
      // vertical-text line lengths) change line breaks: one follow-up remeasure with them in the DOM
      const wSig = [...secWSpecs, ...colSpecs, ...vertSpecs]
        .map((s) => `${Math.round(s.widthPx ?? -1)}:${Math.round(s.contentWPx ?? -1)}`)
        .join(',')
      if (wSig !== secWidthSig) {
        secWidthSig = wSig
        followUp('width')
      }
      if (colGranted) followUp('columns')
      // freshly applied per-block letter-spacing changes line breaks the same way
      const cSig =
        charSpecs.length === 0
          ? ''
          : `${charSpecs.length}:${[...new Set(charSpecs.map((s) => s.charSpacePt))].join(',')}`
      if (cSig !== charSpaceSig) {
        charSpaceSig = cSig
        followUp('charSpace')
      }
      // the last page paints as a full sheet like the ones above it:
      // extend the canvas to that page's paper bottom, measured from the last gap
      const gapEls = pm.querySelectorAll('.page-gap:not(.page-gap-carry)')
      const lastGapEl = gapEls[gapEls.length - 1]
      const last = slices[slices.length - 1]
      // a mixed-column last page paints its blocks pulled up over the vacated
      // stacked-column space, and no gap below it takes that space back (the
      // gaps above do, pullUp): the flow would run the canvas past the paper
      const lastPullUp =
        viewMode === 'print' &&
        !readMode &&
        last?.regions &&
        colMode === 'mixed' &&
        last.physHeight !== undefined
          ? last.end - last.start + (last.repeatHeader?.height ?? 0) - last.physHeight
          : 0
      const lastSec = last ? (secList?.[last.section]?.settings ?? section) : undefined
      let sheetBottom: number | null = null
      if (lastGapEl && slices.length > 1 && lastSec) {
        const lastHf = hfHs?.[last.section] ?? singleHfPx
        const paperTop =
          (lastGapEl.getBoundingClientRect().bottom - pm.getBoundingClientRect().top) / factor -
          effectiveTopPx(lastSec, lastHf.headerPx)
        sheetBottom = paperTop + twipsToPx(lastSec.pageHeight)
      } else if (lastPullUp > 0.5 && lastSec) {
        sheetBottom = twipsToPx(lastSec.pageHeight)
      }
      if (sheetBottom !== null && lastPullUp > 0.5) {
        // the page's content fits its paper (the engine sliced it by physical
        // height): the canvas ends at the paper bottom, not the stacked flow end
        pm.style.height = `${Math.round(sheetBottom)}px`
        pm.style.removeProperty('min-height')
      } else if (sheetBottom !== null) {
        pm.style.minHeight = `${Math.round(sheetBottom)}px`
        pm.style.removeProperty('height')
      } else {
        pm.style.removeProperty('min-height')
        pm.style.removeProperty('height')
      }
      // endnote area: Word puts it right after the last body line, not at the page
      // bottom — anchor it to the flow end measured in the final display state
      setEndnotesAreaTop(
        endnoteItems.length > 0
          ? endnotesAnchorY(
              pm,
              (pm.closest('.page-wrap') ?? pm).getBoundingClientRect().top,
              factor,
            )
          : null,
      )
      // for real-device verification/troubleshooting: current slices and block geometry (read-only snapshot, no functional dependency)
      ;(window as unknown as Record<string, unknown>).__pageDebug = {
        slices,
        fastPasses,
        fastReject,
        resumePasses,
        resumeReject,
        resumePage,
        resumeDiag,
        colMode,
        retrigger,
        followUps,
        colSpecs: colSpecs.map((s) => ({
          w: s.widthPx === undefined ? null : Math.round(s.widthPx),
          dx: Math.round(s.dx),
          dy: Math.round(s.dy),
          cls: s.el.className.slice(0, 30),
        })),
        secs: secList?.map((s, i) => ({
          startType: s.startType,
          cols: sectionColumns(s),
          first: s.firstBlockIndex,
          last: s.lastBlockIndex,
          contentH: hfHs
            ? Math.round(sectionGeoms(secList, hfHs)[i]?.contentHeight ?? -1)
            : undefined,
        })),
        blocks: blocks.map((b) => ({
          top: b.top,
          height: b.height,
          docxIndex: b.docxIndex,
          section: b.section,
          empty: b.emptyPara,
          nLines: b.lineBoxes?.length,
          oversize: b.oversizeLineH,
        })),
        tableRows: blocks
          .filter((b) => b.tableRows)
          .map((b) => ({
            top: b.top,
            rows: b.tableRows!.map((r) => ({
              h: Math.round(r.height),
              cb: r.contentBottom === undefined ? null : Math.round(r.contentBottom),
              cuts: r.cutYs?.map((c) => Math.round(c)) ?? null,
            })),
          })),
        remeasureMs: performance.now() - tStart,
        measureMs: tMeasure,
        sliceMs: tSlice,
        sliceIters,
        sliceSplit,
        commitMs: tCommit,
        syncMs,
        gapsBuildMs: tGapsBuild,
        setGapsMs: tSetGaps,
      }
      queueFrame(() => {
        const tf = performance.now()
        queueFrame(() => {
          const dbg = (window as unknown as Record<string, Record<string, unknown>>).__pageDebug
          if (dbg) dbg.frameMs = performance.now() - tf
        })
      })
      setGapNoteIds((prev) => {
        if (prev.size === gapIds.size && [...gapIds].every((id) => prev.has(id))) return prev
        return gapIds
      })
    }
    locate()
  }
  const onUpdate = (
    fastIndex: number | null = null,
    dirtyIndex: number | null = fastIndex,
    isFollowUp = false,
  ) => {
    if (disposed || editor?.isDestroyed) return
    if (fastIndex === null) fastEdits = null
    else fastEdits?.add(fastIndex)
    dirtyFrom = dirtyIndex === null || dirtyFrom === null ? null : Math.min(dirtyFrom, dirtyIndex)
    // while the tail streams, chunks land every few frames: a plain debounce
    // would either never fire (dense chunks) or pay a whole-document pass
    // per chunk (sparse ones); keep the pass already due and pace new ones
    if (isPhasedContentPending(editor?.view)) {
      if (timer) return
      // a whole-document pass grows with the streamed content; keep it to a
      // fraction of the streaming time so the tail lands sooner
      const gap = Math.min(
        STREAMING_PASS_GAP_MAX_MS,
        Math.max(STREAMING_PASS_GAP_MS, lastPassMs * STREAMING_PASS_DUTY),
      )
      const delay = Math.max(300, gap - (performance.now() - lastPassAt))
      timer = window.setTimeout(remeasure, delay)
      return
    }
    if (timer) window.clearTimeout(timer)
    // a whole-document pass after every pause blocks typing on long
    // documents: wait longer when the last pass was slow (Word paginates in
    // the background too); short documents keep the 300 ms feel. A typed
    // edit arriving after a follow-up re-arms the timer with the edit delay.
    timer = window.setTimeout(
      remeasure,
      isFollowUp
        ? FOLLOW_UP_PASS_DELAY_MS
        : Math.min(EDIT_PASS_DEBOUNCE_MAX_MS, Math.max(300, lastPassMs * EDIT_PASS_DUTY)),
    )
  }
  // while a phased open streams its tail, this effect re-runs as the section
  // state fills in: a synchronous whole-document pass per run made a long
  // open quadratic, so the paced scheduler takes it (the last chunk's update
  // still lands a full pass once the tail has settled)
  if (isPhasedContentPending(editor?.view)) onUpdate()
  else remeasure()
  // async @font-face loading triggers a full reflow (line-break points change); pagination
  // must be remeasured, and cached line samples invalidated (block heights may not change)
  // header/footer strips probed under a fallback face re-measure too
  // (debounced: loadingdone fires per face, thousands of times on CJK documents)
  let hfTimer: number | undefined
  const onFontsChanged = (reprobeHf: boolean) => {
    if (disposed || editor?.isDestroyed) return
    bumpLineSampleFontEpoch()
    if (reprobeHf) {
      bumpHfProbeFontEpoch()
      if (hfTimer) window.clearTimeout(hfTimer)
      hfTimer = window.setTimeout(() => setHfMeasureEpoch((e) => e + 1), 300)
    }
    onUpdate()
  }
  // the epoch bump re-runs this effect; an already-settled ready promise must not re-probe
  const fontsLoading = document.fonts.status === 'loading'
  document.fonts.ready.then(() => onFontsChanged(fontsLoading)).catch(() => {})
  const onLoadingDone = () => onFontsChanged(true)
  document.fonts.addEventListener('loadingdone', onLoadingDone)
  scroller.addEventListener('scroll', locate, { passive: true })
  const onDocUpdate = ({ transaction }: { transaction: Transaction }) => {
    resetWidthPassHistory(colWidthPass)
    onUpdate(singleInlineEditIndex(transaction), firstChangedTopLevelIndex(transaction))
  }
  editor?.on('update', onDocUpdate)
  // justify-shrink re-decides via decoration-only transactions that move the
  // wrap points of justified paragraphs; tiptap 'update' fires only on doc
  // changes, so without this the inline gap widgets keep their pre-shrink cut
  // positions and force a stretched-sparse page-last line (r177). The stale
  // block re-samples via the shrink fingerprint in lineSampleSig.
  // the shrink list covers every justified paragraph; only the entries that
  // differ from the last list moved a wrap point, so the pass resumes there
  let shrinkSig = new Map<number, string>()
  const onShrinkTr = (props: { transaction: Transaction }) => {
    const decos = props.transaction.getMeta(justifyShrinkPluginKey) as
      Array<{ from: number; to: number; type?: { attrs?: { style?: string } } }> | undefined
    if (decos && editor) {
      const next = new Map<number, string>()
      // guard: DecorationSet.create nulls out consumed entries of the array
      // it is handed — a plugin seeing this meta first must not crash us
      for (const d of decos) if (d) next.set(d.from, `${d.to}:${d.type?.attrs?.style ?? ''}`)
      let minPos = Infinity
      for (const [from, sig] of next)
        if (shrinkSig.get(from) !== sig) minPos = Math.min(minPos, from)
      for (const from of shrinkSig.keys()) if (!next.has(from)) minPos = Math.min(minPos, from)
      shrinkSig = next
      if (minPos === Infinity) return
      const { doc: pmDoc } = editor.state
      followUpAt('justify-shrink', pmDoc.resolve(Math.min(minPos, pmDoc.content.size)).index(0))
      return
    }
    if (props.transaction.getMeta(floatFlowChangedMeta)) followUp('float-flow')
  }
  editor?.on('transaction', onShrinkTr)
  return () => {
    disposed = true
    for (const frame of frames) cancelAnimationFrame(frame)
    frames.clear()
    if (timer) window.clearTimeout(timer)
    if (hfTimer) window.clearTimeout(hfTimer)
    document.fonts.removeEventListener('loadingdone', onLoadingDone)
    scroller.removeEventListener('scroll', locate)
    editor?.off('update', onDocUpdate)
    editor?.off('transaction', onShrinkTr)
  }
}
