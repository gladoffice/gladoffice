// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { justifyShrinkPluginKey } from '@gladoffice/docs-core/editor/justify-shrink'
import { type Transaction } from '@tiptap/pm/state'
import { type SectionSettings } from '@gladoffice/docx-engine'
import {
  appendEndnotesBlock,
  appendFloatSpillBlock,
  assignSections,
  bumpLineSampleFontEpoch,
  carryStreamedSamples,
  endnotesAnchorY,
  createLineRectsCache,
  liveSections,
  measureBlocks,
  type LineAnchor,
  pageNumbers,
  sliceWithLineSplit,
  type SliceOutputs,
  type BlockBox,
  pageAt,
  newWidthPassState,
  resetWidthPassHistory,
  blockInlineExtraPx,
  paperWidthPx,
  pageLeftPx,
  sectionGeoms,
  effectiveTopPx,
  formatPageNumber,
  visiblePageCount,
  isResumePage,
  type PageSlice,
  type PassResume,
} from '@gladoffice/docs-core/pagination'
import {
  alignGapHfStrips,
  alignTableGapFills,
  floatFlowChangedMeta,
  insideFloatTable,
  setMeasuringNatural,
  setPageGaps,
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
import { syncLineNumbers } from '@gladoffice/docs-core/editor/line-numbers'
import { syncMarginAnnotations } from '@gladoffice/docs-core/editor/margin-annotations'
import { bumpHfProbeFontEpoch } from '@gladoffice/docs-core/editor/hf-dom'
import { FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import { collectHeadings } from '@gladoffice/docs-core/editor/headings'
import { setBodyFieldResults } from '@gladoffice/docs-core/editor/layout-field-decos'
import { NO_LAYOUT_FIELDS, passLayoutFields } from './layout-fields-pass'
import { applyTocPageDisplays } from '@gladoffice/docs-core/editor/toc-refresh'
import { BlockIndex } from '@gladoffice/docs-core/pagination-index'
import {
  PHASED_CONTENT_SETTLED_EVENT,
  isPhasedContentPending,
} from '@gladoffice/docs-core/phased-content'
import {
  blocksKeepSlicing,
  firstChangedTopLevelIndex,
  singleInlineEditIndex,
  type FastPassBlock,
} from '@gladoffice/docs-core/editor/pagination-fast-path'
import { twipsToPx } from './units'
import { buildPrintPageGaps } from './pagination-print-gaps'
import { lastPageFootnoteAreaOf } from './last-page-footnotes'
import { applyBlockPatches, applyLayoutSpecs } from './pagination-block-patches'
import { publishPageDebug } from './pagination-debug'
import type { PaginationContext } from './pagination-context'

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

export type { PaginationContext } from './pagination-context'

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
    setFootnotesArea,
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
    for (const gap of pm.querySelectorAll(
      '.page-gap:not(.page-gap-carry), .page-repeat-header:not(.page-gap *)',
    )) {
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
      if (pmEl() && editor) setMeasuringNatural(editor.view, false)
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
    if (editor) setMeasuringNatural(editor.view, true)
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
            colGeomsFor(sectionGeoms(secList, hfHs!), secList),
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
        firstPageFloats = buildPrintPageGaps({
          doc,
          section,
          editor,
          editNote,
          evenOddHf,
          hfResolveAt,
          hfSections,
          mirrorMargins,
          pageFootnotesOf,
          pendingWatermarkImage,
          singleHfPx,
          titlePg,
          watermarkDirty,
          pm,
          factor,
          canvasTop,
          pageLeftOf,
          mixedPaper,
          slices,
          blocks,
          secList,
          hfHs,
          floatSplits,
          blockIndex,
          fields,
          gaps,
          carryGaps,
          overlayCutAnchors,
          lineRectsOf,
          gapIds,
        })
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
      applyBlockPatches({
        blocks,
        blockIndex,
        editor,
        layoutBatch,
        stage,
        rowFills,
        oversizeClips,
        floatVShifts,
        floatFlows,
        floatSplits,
        carryGaps,
        gaps,
      })
      setMeasuringNatural(editor.view, false)
      setPageGaps(editor.view, gaps, firstPageFloats, layoutBatch)
      stage('pageGaps')
      const { colSpecs, colGranted, secWSpecs, vertSpecs, charSpecs } = applyLayoutSpecs({
        blocks,
        slices,
        secList,
        hfHs,
        section,
        viewMode,
        readMode,
        colMode,
        mirrorMargins,
        paperWPx,
        colWidthPass,
        editor,
        layoutBatch,
      })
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
      // the last page's footnotes end at its bottom margin line (no gap below it)
      const lastPaperBottom =
        sheetBottom ?? (slices.length === 1 && lastSec ? twipsToPx(lastSec.pageHeight) : null)
      const pmBox = pm.getBoundingClientRect()
      const wrapBox = (pm.closest('.page-wrap') ?? pm).getBoundingClientRect()
      setFootnotesArea?.(
        viewMode === 'print' && !readMode && lastSec && lastPaperBottom !== null
          ? lastPageFootnoteAreaOf({
              pageNotes: pageFootnotesOf(blocks, slices),
              slices,
              secList,
              section,
              hfHs,
              singleHfPx,
              mirrorMargins,
              paperTop:
                (pmBox.top - wrapBox.top) / factor +
                lastPaperBottom -
                twipsToPx(lastSec.pageHeight),
              paperLeft: (pmBox.left - wrapBox.left) / factor + pageLeftOf(lastSec),
            })
          : null,
      )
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
      publishPageDebug({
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
        colSpecs,
        secList,
        hfHs,
        blocks,
        tStart,
        tMeasure,
        tSlice,
        sliceIters,
        sliceSplit,
        tCommit,
        syncMs,
        tGapsBuild,
        tSetGaps,
      })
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
  // a streamed open settled: the due pass runs now, not at the streaming pace (runtime spec)
  const onPhasedSettled = () => {
    if (disposed || editor?.isDestroyed || !timer || isPhasedContentPending(editor?.view)) return
    window.clearTimeout(timer)
    remeasure()
  }
  document.addEventListener(PHASED_CONTENT_SETTLED_EVENT, onPhasedSettled)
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
    document.removeEventListener(PHASED_CONTENT_SETTLED_EVENT, onPhasedSettled)
  }
}
