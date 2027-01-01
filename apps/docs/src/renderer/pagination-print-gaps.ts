// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The print view's page gaps of one pagination pass: per-gap headers, footers,
// footnotes and floats, the first page's floats, cut anchors and TOC page numbers
// (moved out of mountPagination's remeasure pass, pagination-controller.ts).
import type { Editor } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import type { HeaderFooter, HfImage, SectionInfo, SectionSettings } from '@gladoffice/docx-engine'
import {
  anchorElement,
  breakLineAnchor,
  isOnLine,
  lineStartAnchor,
  nextLineAnchor,
  type LineAnchor,
  hfVariantOf,
  pageNumbers,
  type BlockBox,
  type DomLineRectsFn,
  type FloatSplitPatch,
  columnLayoutSpecs,
  splitIndent,
  columnPlaces,
  firstColumnDx,
  sectionVertical,
  sectionColGeom,
  verticalNoteAreas,
  pageAt,
  singleCutCell,
  sectionFirstPages,
  sectionPageBox,
  effectiveTopPx,
  effectiveBottomPx,
  formatPageNumber,
  visiblePageCount,
  type SectionHfHeights,
  type PageSlice,
} from '@gladoffice/docs-core/pagination'
import { GAP_BAND, type PageGapSpec } from '@gladoffice/docs-core/editor/pagination-gaps'
import { pageMargins } from '@gladoffice/docs-core/page-margins'
import { revisionDisplayState } from '@gladoffice/docs-core/editor/revision-view'
import {
  hfHasVisibleContent,
  hfStripGeom,
  makeGapHfEl,
  hfImageHangsOnPara,
  makeHfFloatImgEl,
  type HfFloatBox,
} from '@gladoffice/docs-core/editor/hf-dom'
import { footnoteLineHeightPx, FOOTNOTE_SEPARATOR_H } from '@gladoffice/docs-core/line-metrics'
import type { LayoutFields } from '@gladoffice/docs-core/layout-fields'
import { chapterOf, tocTargets } from '@gladoffice/docs-core/editor/toc-field'
import type { DocState, HfView } from './doc-state'
import type { BlockIndex } from '@gladoffice/docs-core/pagination-index'
import { getLang } from '@gladoffice/docs-core/i18n/locale'
import { makeGapNotesEl } from './note-dom'
import { twipsToPx } from './units'
import { cellRepeatHeader, cloneRepeatedHeaderRows, hashStr } from './page-repeat-header'
import type { PaginationContext } from './pagination-context'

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

/** Other cells with lines on the continuation page need the same vertical space. */
function continuedCellPositions(
  view: Editor['view'],
  row: HTMLTableRowElement,
  host: HTMLTableCellElement,
  cutY: number,
  factor: number,
  lineRectsOf: DomLineRectsFn,
): number[] | null {
  const rows = Array.from(host.closest('table')!.rows).filter(
    (r) => !r.matches('.page-gap, .page-repeat-header'),
  )
  const cutIndex = rows.indexOf(row)
  const positions: number[] = []
  for (let i = 0; i <= cutIndex; i++) {
    for (const cell of rows[i].cells) {
      if (cell === host || i + cell.rowSpan <= cutIndex) continue
      const offset = (cutY - cell.getBoundingClientRect().top) / factor
      const anchor = nextLineAnchor(cell, offset, factor, lineRectsOf)
      if (!anchor) continue
      if (anchorElement(anchor)?.closest('td, th') !== cell) return null
      const pos = posFromAnchor(view, anchor)
      if (pos == null) return null
      positions.push(pos)
    }
  }
  return positions
}

const NO_GAP = { marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 }

/** how far below a page boundary the next block may start and still take that page turn */
const NEXT_BLOCK_SLACK_PX = 24

/** What the print view's page-gap build reads from mountPagination and its pass. */
interface PrintGapsInput {
  doc: DocState
  section: SectionSettings
  editor: Editor
  editNote: PaginationContext['editNote']
  evenOddHf: boolean
  hfResolveAt: PaginationContext['hfResolveAt']
  mirrorMargins: boolean
  pageFootnotesOf: PaginationContext['pageFootnotesOf']
  textEnds: number[]
  pendingWatermarkImage: PaginationContext['pendingWatermarkImage']
  singleHfPx: SectionHfHeights
  titlePg: boolean
  watermarkDirty: boolean
  pm: HTMLElement
  factor: number
  canvasTop: number
  pageLeftOf: (set: SectionSettings) => number
  mixedPaper: boolean
  slices: PageSlice[]
  blocks: BlockBox[]
  secList: SectionInfo[] | null
  hfHs: SectionHfHeights[] | null
  floatSplits: FloatSplitPatch[]
  blockIndex: BlockIndex
  fields: LayoutFields
  gaps: PageGapSpec[]
  carryGaps: Map<number, number>
  overlayCutAnchors: LineAnchor[]
  lineRectsOf: DomLineRectsFn
  gapIds: Set<string>
}

/**
 * Build the print view's page gaps into `gaps` (and `carryGaps`,
 * `overlayCutAnchors`, `gapIds`); returns the first page's floats.
 */
export function buildPrintPageGaps(
  input: PrintGapsInput,
): { els: HTMLElement[]; key: string } | undefined {
  const {
    doc,
    section,
    editor,
    editNote,
    evenOddHf,
    hfResolveAt,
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
  } = input
  let firstPageFloats: { els: HTMLElement[]; key: string } | undefined
  const pmRect = pm.getBoundingClientRect()
  const pageNotes = pageFootnotesOf(blocks, slices)
  // per-page header/footer for the gaps (previous page's footer + next page's
  // header), variant-selected like the pagination preview (first page / odd-even /
  // per-section references), with real page numbers for the '#' marker
  const nums = secList ? pageNumbers(slices, secList) : slices.map((_, n) => n + 1)
  const firsts = sectionFirstPages(slices)
  const hfOfPage = (idx: number): { headerPx: number; footerPx: number } => {
    const h = hfHs?.[slices[idx].section] ?? singleHfPx
    return firsts[idx]
      ? {
          headerPx: h.firstHeaderPx ?? h.headerPx,
          footerPx: h.firstFooterPx ?? h.footerPx,
        }
      : h
  }
  const parsed = doc.parsed
  // floating shapes (watermarks) must not stack into the strip (mirrors
  // PaginationPreview); they render separately as per-page behind-text images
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
    const resolved = hfResolveAt(si, kind, variant)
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
    const hfH = hfOfPage(pageIdx)
    const side = pageMargins(s, nums[pageIdx], mirrorMargins)
    return {
      pageW: twipsToPx(s.pageWidth),
      pageH: twipsToPx(s.pageHeight),
      marginLeft: twipsToPx(side.left),
      marginRight: twipsToPx(side.right),
      // The lead widget sits at the canvas body origin. Later widgets sit at
      // the gap's end, where the next page's body begins.
      marginTop: pageIdx === 0 ? canvasTop : effectiveTopPx(s, hfH.headerPx),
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
    (fields.hfField('SECTIONPAGES', pageIdx) ?? '') +
    '·' +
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
  /** a page's floating header and footer drawings, all placed from the top of its body */
  const pageFloatsOf = (pageIdx: number, host: 'gap' | 'lead') => {
    const box = floatBoxOf(pageIdx)
    const s = secList?.[slices[pageIdx].section]?.settings ?? section
    const top = box.pageH - twipsToPx(s.footerDist ?? 720) - hfOfPage(pageIdx).footerPx
    const footerBox = { ...box, paraOriginY: top }
    const header = pageHfOf(pageIdx, 'header').floats
    const footer = pageHfOf(pageIdx, 'footer').floats
    return {
      box,
      els: [
        ...header.map((img) => () => makeHfFloatImgEl(img, box, host)),
        ...footer.map((img) => () => makeHfFloatImgEl(img, footerBox, host)),
      ],
      key: `${floatSig(header)}/${footer.length ? `${floatSig(footer)}@${top.toFixed(1)}` : ''}`,
    }
  }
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
  const gapStripLeft = (set: SectionSettings, box: { contentWidth: number }, pageIdx: number) =>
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
  const columnSpecs = new Map(
    slices.some((s) => s.regions)
      ? columnLayoutSpecs(blocks, slices, secList ?? []).map((spec) => [spec.el, spec])
      : [],
  )
  /** how far the page ends so far have moved the rest of a paragraph */
  const tails = new Map<HTMLElement, { dx: number; dy: number }>()
  const endnotes = blocks.find((b) => b.isEndnotes)
  const endTop = endnotes && endnotes.top + (endnotes.spaceBeforePx ?? 0)
  const cutPosition = (el: HTMLElement, cut: number) => {
    const anchor =
      breakLineAnchor(el, cut, factor) ??
      lineStartAnchor(el, cut, factor, lineRectsOf) ??
      nextLineAnchor(el, cut, factor, lineRectsOf)
    let pos = anchor ? posFromAnchor(editor.view, anchor) : undefined
    // the pictures and note marks before the line's first text
    while (pos !== undefined) {
      const before: Node | null = editor.state.doc.resolve(pos).nodeBefore
      if (!before?.isAtom || before.isText || before.type.name === 'hardBreak') break
      const mark = editor.view.nodeDOM(pos - before.nodeSize)
      if (!(mark instanceof Element) || !isOnLine(mark, anchor!, el)) break
      pos -= before.nodeSize
    }
    return pos
  }
  let bandCuts = 0
  /** the lines a paragraph has in the later columns of a page */
  const cutAtColumns = (page: PageSlice) => {
    for (const { start, end, dx, dy } of columnPlaces(page, secList ?? []).slice(1)) {
      const b = end - start > 0.5 && blockIndex.containing(start, (bb) => !!bb.el)
      const placed = b && b.top < start - 0.5 && columnSpecs.get(b.el!)
      if (!placed || b.el!.matches('[data-doc-protected]') || b.el!.querySelector('tr')) continue
      const pos = cutPosition(b.el!, start - b.top - (b.spaceBeforePx ?? 0))
      if (pos == null) continue
      const pageDy = tails.get(b.el!)?.dy ?? -placed.dy
      const indent = splitIndent(placed.split, 'tail')
      const tail = { pos, dx: dx - placed.dx - indent, dy: pageDy + dy }
      gaps.push({ after: b.el!, bandOnly: true, tail, metrics: NO_GAP, raisePx: 0, joinPx: 0 })
      bandCuts++
    }
  }
  slices.forEach((page, k) => {
    const slice = slices[k + 1]
    if (page.regions) cutAtColumns(page)
    const prevSec = secList?.[page.section]?.settings ?? section
    const sideways = sectionVertical(prevSec)
    const bands = sideways && page.regions?.[0].columns
    if (!slice && !bands) return
    // a same-start predecessor that is zero-height is a deliberate blank page
    // (leading/double w:br, even/odd parity): it needs its own gap band so the
    // blank sheet paints (pad below covers its full paper height); other
    // same-start duplicates draw only one band
    if (slice && slice.start === slices[k].start && slices[k].end > slices[k].start) return
    // gap = previous page's (its section's) bottom margin + inter-page band + this page's (its section's) top margin
    const nextSec = slice ? (secList?.[slice.section]?.settings ?? section) : prevSec
    // effective margins after header/footer push-down (an over-tall header pushes
    // the body down); a titlePg section's first page uses the first-page variant's
    // heights so the gap band matches the slice capacity (firstContentHeight)
    const prevHf = hfOfPage(k)
    const nextHf = slice ? hfOfPage(k + 1) : prevHf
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
    let bandTop = 0
    let bandStart = page.start
    if (bands) {
      const { colWidthPx, gapPx } = sectionColGeom(secList![page.section], prevContentH)
      for (const { start } of bands.slice(1)) {
        const across = start - bandStart
        bandStart = start
        bandTop += colWidthPx + gapPx
        const b = blockIndex.containing(start, (bb) => !!bb.el)
        if (!b?.el || b.top >= start - 0.5 || b.el.querySelector('tr')) continue
        const pos = cutPosition(b.el, start - b.top - (b.spaceBeforePx ?? 0))
        if (pos == null) continue
        const from = tails.get(b.el)
        const tail = {
          pos,
          dx: (from?.dx ?? 0) + (sideways === 'btLr' ? -across : across),
          dy: (from?.dy ?? 0) + colWidthPx + gapPx,
        }
        tails.set(b.el, tail)
        gaps.push({ after: b.el, bandOnly: true, tail, metrics, raisePx: 0, joinPx: 0 })
        bandCuts++
      }
    }
    if (!slice) return
    const used =
      slices[k].end - slices[k].start + (sideways ? 0 : (slices[k].repeatHeader?.height ?? 0))
    const items = pageNotes[k] ?? []
    const flow = items[0]?.flow
    const notesPx =
      items.length > 0 ? items.reduce((s, n) => s + n.height, 0) + FOOTNOTE_SEPARATOR_H : 0
    // the notes of vertical text stand beside it, above the gap
    const fnH = flow ? 0 : notesPx
    const physUsed = !sideways && slices[k].regions ? (slices[k].physHeight ?? used) : used
    // Endnotes are positioned over the paper and leave no room in the editor flow.
    const endPage = sideways && endTop !== undefined && slice.start >= endTop
    const remaining = Math.max(
      0,
      prevContentH - (endPage ? Math.max(0, endTop - slices[k].start) : physUsed),
    )
    const pullUp = Math.max(0, used - physUsed)
    // used excludes the reserved footnote height (footnoteExtraPx inflates capacity
    // bookkeeping, not DOM coordinates), and the notes area already extends the gap
    // by fnH: pad covers only the rest of the shortfall
    const pad = Math.max(0, Math.round(remaining - fnH))
    // previous page's footer (bottom-margin band) + next page's header (top-margin
    // band), so the canvas shows headers/footers on every page like Word
    const gapFooter = pageHfOf(k, 'footer')
    const gapHeader = pageHfOf(k + 1, 'header')
    const hfEls: Array<() => HTMLElement> = []
    if (!slices[k].parityBlank && gapStripNeeded(gapFooter, edgeFooterHf)) {
      const box = sectionPageBox(prevSec)
      hfEls.push(() => {
        const el = makeGapHfEl({
          kind: 'footer',
          value: gapFooter.value ?? { text: '' },
          images: gapFooter.images,
          pageNo: pageNoTextOf(k),
          pageTotal: visiblePages,
          geom: { ...hfStripGeom(prevSec), stripLeft: gapStripLeft(prevSec, box, k) },
          fieldText: (instr) => fields.hfField(instr, k),
          // the pass reruns when the markup view changes (document-layout paginationContext)
          original: revisionDisplayState.mode === 'original',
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
        return el
      })
    }
    if (!slices[k + 1].parityBlank && gapStripNeeded(gapHeader, edgeHeaderHf)) {
      const box = sectionPageBox(nextSec)
      // the strip cannot start below the body top: a top margin under headerDist pins it higher
      const headerStripTop = Math.min(box.headerDist, metrics.marginTop)
      hfEls.push(() => {
        const el = makeGapHfEl({
          kind: 'header',
          value: gapHeader.value ?? { text: '' },
          images: gapHeader.images,
          pageNo: pageNoTextOf(k + 1),
          pageTotal: visiblePages,
          fieldText: (instr) => fields.hfField(instr, k + 1),
          original: revisionDisplayState.mode === 'original',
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
        return el
      })
    }
    // the next page's floats, from that page's origin (the gap's bottom edge is marginTop
    // above it), like PaginationPreview's per-page watermark layer
    const nextFloats = pageFloatsOf(k + 1, 'gap')
    hfEls.push(...nextFloats.els)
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
            hfKey: `${pageNoTextOf(k)}·${pageNoTextOf(k + 1)}·${visiblePages}·${gapFooter.section}${gapFooter.variant[0]}·${gapHeader.section}${gapHeader.variant[0]}·${hfSig(gapFooter.value)}·${hfSig(gapHeader.value)}·${hfFieldSig(gapFooter.value, k)}·${hfFieldSig(gapHeader.value, k + 1)}·f${nextFloats.key}·g${mixedWidths ? 1 : 0}:${stripGeomSig(prevSec, k)}:${stripGeomSig(nextSec, k + 1)}`,
          }
        : {}
    // previous page's footnotes: rendered into the top of the gap (page-bottom area), with the
    // gap enlarged by the reserved height; an in-table gap draws them in its fill
    let notes: (() => HTMLElement[]) | undefined
    let notesKey: string | undefined
    let notesTop: string | undefined
    let notesMetrics = metrics
    if (items.length > 0) {
      const contentW = twipsToPx(prevSec.pageWidth - prevSec.marginLeft - prevSec.marginRight)
      const bodyLeft = bodyLeftOf(prevSec, k)
      const page = { left: bodyLeft, top: 0, fill: contentW }
      const areas = flow
        ? verticalNoteAreas(items, page, input.textEnds[k], slices[k])
        : [{ items, left: bodyLeft, top: 0, width: contentW, height: fnH }]
      const boxes = areas.map((area) => ({
        ...area,
        bottom: flow
          ? `${prevContentH - area.top - area.height + metrics.marginBottom + GAP_BAND + metrics.marginTop}px`
          : '',
      }))
      notes = () =>
        boxes.map((area) => {
          const el = makeGapNotesEl(
            area.items,
            area.left,
            area.width,
            area.height,
            footnoteLineHeightPx(prevSec.docGrid),
            (id) => editNote('footnote', id),
          )
          if (flow) Object.assign(el.style, { top: 'auto', bottom: area.bottom })
          else if (notesTop) el.style.top = notesTop
          return el
        })
      notesKey = `${getLang()}:${Math.round(notesPx)}:${boxes.map((b) => `${b.left.toFixed(1)}${b.bottom}`)}:${items.map((n) => `${n.no}${n.text}${n.fromPx ?? ''}${n.band ?? ''}`).join('|')}`
      if (flow) notesKey += `:${flow.mode}${flow.linePx}`
      notesMetrics = { ...metrics, marginBottom: metrics.marginBottom + fnH }
    }
    const markShown = () => items.forEach((n) => gapIds.add(n.id))
    // split floating table: the boundary is one of its row cuts, so the
    // page turn is an in-table gap of the float; the anchor paragraph
    // below it shares that top and must not take a block gap
    // the block this page turn starts: the one whose top is the boundary or, when the
    // boundary lies below the last line of the block containing it (the space before a
    // paragraph that opens with a page break, prison-population-*), the next block
    const startBlockAt = (y: number): number => {
      const exact = blockIndex.firstAtTop(y)
      if (exact >= 0) return exact
      const held = blockIndex.containing(y, (bb) => !!bb.el)
      if (!held?.el || held.el.querySelector('tr')) return -1
      const cut = y - held.top - (held.spaceBeforePx ?? 0)
      if (
        breakLineAnchor(held.el, cut, factor) ||
        nextLineAnchor(held.el, cut, factor, lineRectsOf)
      )
        return -1
      const k = blocks.indexOf(held)
      const next = blocks.findIndex((bb, j) => j > k && !!bb.el)
      return next >= 0 && blocks[next].top - y < NEXT_BLOCK_SLACK_PX ? next : -1
    }
    const partAt = ({ tables, regions }: PageSlice) =>
      (regions?.[0].columns[0].tables ?? tables)?.find(
        ({ from }) => Math.abs(from - slice.start) < 0.5,
      )
    // a page without text that shows the last part ends where it begins: this turn comes after it
    const pastTable = !!partAt(slices[k])
    const fsplit = pastTable
      ? undefined
      : floatSplits.find((f) => f.cutYs.some((y) => Math.abs(y - slice.start) < 0.5))
    // the last part's header stands on its page apart from the text
    const repeatHeader = slice.repeatHeader ?? partAt(slice)?.repeatHeader
    const fsBlock = fsplit
      ? blocks[blockIndex.firstAtTop(fsplit.blockTop, (bb) => !!bb.el && !!bb.floatTable)]
      : undefined
    const i = fsBlock ? -1 : startBlockAt(slice.start)
    if (i >= 0 && blocks[i].el) {
      // footnotes sit at the paper bottom (Word): shift past the padding
      if (pad > 0) notesTop = `${5 + pad}px`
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
    // Mid-paragraph or in-table page break: find its cut anchor.
    const b =
      fsBlock ?? (pastTable ? undefined : blockIndex.containing(slice.start, (bb) => !!bb.el))
    if (!b?.el) {
      // deliberate trailing blank page (document ends with a page break): no
      // anchor block exists — hang the gap at the document end so the blank
      // sheet paints (min-height extension below covers its paper height)
      if (endPage || k + 2 === slices.length || slice.notes?.[0]?.onward) {
        gaps.push({
          pos: editor.state.doc.content.size,
          kind: 'inline',
          boundaryY: slice.start,
          metrics:
            pad > 0
              ? { ...notesMetrics, marginBottom: notesMetrics.marginBottom + pad }
              : notesMetrics,
          ...(pullUp > 0.5 ? { pullUp } : {}),
          ...(notes ? { notes, notesKey } : {}),
          ...hfProps,
        })
        markShown()
      }
      return
    }
    // block-relative Y of the cut (a shifted float's rows start at its --tblp-dy)
    const cutOff = slice.start - b.top - (b.spaceBeforePx ?? 0) - (fsBlock ? fsplit!.dyPx : 0)
    const tableCut = b.el.querySelector('tr')
    // the rows of a vertical table stand side by side: a gap row between two would cover them
    if (tableCut && !sideways) {
      // in-table cut point: insert an in-table gap row (display:table-row widget)
      // before the broken row (next page's first row). Positioning must subtract the
      // gap's own height: a tr's DOM offset includes in-table gaps above it, so
      // subtract them before comparing with the slice's gapless virtual coordinates
      const gapRects = Array.from(b.el.querySelectorAll('.page-gap-inline')).map((g) =>
        g.getBoundingClientRect(),
      )
      const elTop = b.el.getBoundingClientRect().top
      let matched = false
      let cutRow: HTMLTableRowElement | null = null
      let cutRowOff = 0
      for (const tr of Array.from(b.el.querySelectorAll('tr')).filter(
        (r) => !r.closest('.doc-nested-table') && !r.classList.contains('page-repeat-header'),
      )) {
        const trTop = tr.getBoundingClientRect().top
        const gapsAbove = gapRects.reduce((s, g) => (g.top <= trTop ? s + g.height : s), 0)
        const off = (trTop - elTop - gapsAbove) / factor
        // last real row starting at/above the cut = the row the cut falls inside
        if (!tr.classList.contains('page-gap') && off <= cutOff + 0.5) {
          cutRow = tr
          cutRowOff = off
        }
        if (Math.abs(off - cutOff) < 1.5) {
          matched = true
          try {
            const $pos = editor.view.state.doc.resolve(editor.view.posAtDOM(tr, 0))
            const table = tr.closest('table')!
            const repeatHeaderEls = repeatHeader
              ? cloneRepeatedHeaderRows(table).repeatHeaderEls
              : []
            // The clones are real grid rows here, hidden during natural-flow measurement.
            for (const row of repeatHeaderEls) row.classList.add('page-gap-inline')
            // the spanning gap cell must cover exactly the table's column
            // grid: a wider colSpan adds phantom columns, which collapses
            // colgroup-less fixed-layout tables to ~1px columns (makeGapEl)
            const gridCols = Math.max(
              1,
              ...Array.from(table.rows)
                .filter(
                  (r) =>
                    !r.classList.contains('page-gap') &&
                    !r.classList.contains('page-repeat-header'),
                )
                .map((r) => Array.from(r.cells).reduce((s, c) => s + c.colSpan, 0)),
            )
            for (let d = $pos.depth; d > 0; d--) {
              if ($pos.node(d).type.name === 'docTableRow') {
                // the page's notes sit at the paper bottom of the gap's fill (Word)
                if (pad > 0) notesTop = `${5 + pad}px`
                const tableMetrics =
                  pad > 0
                    ? { ...notesMetrics, marginBottom: notesMetrics.marginBottom + pad }
                    : notesMetrics
                gaps.push({
                  pos: $pos.before(d),
                  kind: 'table',
                  cols: gridCols,
                  boundaryY: slice.start,
                  metrics: tableMetrics,
                  ...(notes ? { notes, notesKey } : {}),
                  ...hfProps,
                  ...(repeatHeaderEls.length > 0
                    ? {
                        repeatHeaderEls,
                        // content signature: header edits with unchanged height
                        // must still rebuild the widgets (same rule as hfKey)
                        repeatHeaderKey: String(
                          hashStr(repeatHeaderEls.map((e) => e.outerHTML).join('§')),
                        ),
                      }
                    : {}),
                })
                markShown()
                if (fsplit) {
                  // below the header the page before repeated, too
                  const gapH =
                    tableMetrics.marginBottom +
                    GAP_BAND +
                    metrics.marginTop +
                    (page.start > fsplit.blockTop + 0.5 ? (page.repeatHeader?.height ?? 0) : 0)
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
        if (anchor == null) {
          // no line starts below the cut in this row (blank row bottom, a picture the
          // cut crosses): mark the page turn at its Y so the page still gets its frame
          overlayCutAnchors.push(
            cutRow
              ? { node: cutRow, charOffset: 0, dy: cutOff - cutRowOff }
              : { node: b.el, charOffset: 0, dy: cutOff },
          )
          return
        }
        // anchors inside the read-only nested-table NodeView have no distinct PM
        // position (posAtDOM collapses them all to the node start): overlay markers
        if (anchorElement(anchor)?.closest('.doc-nested-table')) {
          overlayCutAnchors.push(anchor)
          return
        }
        const pos = posFromAnchor(editor.view, anchor)
        if (pos == null) return
        let cutCell = singleCutCell(cutRow, anchor)
        let cellPeerPositions: number[] | null = null
        if (!cutCell && cutRow) {
          const cell = anchorElement(anchor)?.closest<HTMLTableCellElement>('td, th')
          if (cell?.parentElement === cutRow) {
            cellPeerPositions = continuedCellPositions(
              editor.view,
              cutRow,
              cell,
              elTop + cutOff * factor,
              factor,
              lineRectsOf,
            )
            if (cellPeerPositions) cutCell = cell
          }
        }
        if (cutCell) {
          // Bleed the gap to the paper edges from the anchor's block. A
          // repeated header occupies the start of the new page's body.
          const host = anchorElement(anchor)?.closest('td > *, th > *') ?? cutCell
          const r = host.getBoundingClientRect()
          const css = getComputedStyle(host)
          // Inline widgets start at the content box, including on indented list lines.
          const inset = (padding: string, border: string) =>
            (parseFloat(padding) || 0) + (parseFloat(border) || 0)
          const paperLeft = pmRect.left + pageLeftOf(nextSec) * factor
          if (pad > 0) notesTop = `${5 + pad}px`
          markShown()
          gaps.push({
            pos,
            kind: 'cell',
            boundaryY: slice.start,
            metrics: {
              ...notesMetrics,
              marginBottom: notesMetrics.marginBottom + pad,
              // rect offsets from the paper edge already include the page margins
              marginLeft:
                (r.left - paperLeft) / factor + inset(css.paddingLeft, css.borderLeftWidth),
              marginRight:
                (pmRect.right - r.right) / factor -
                pageLeftOf(nextSec) +
                inset(css.paddingRight, css.borderRightWidth),
            },
            ...(pullUp > 0.5 ? { pullUp } : {}),
            ...(notes ? { notes, notesKey } : {}),
            ...hfProps,
            ...(cellPeerPositions?.length ? { cellPeerPositions } : {}),
            ...(slice.repeatHeader
              ? cellRepeatHeader(
                  cutCell.closest('table')!,
                  slice.repeatHeader.height,
                  paperLeft,
                  factor,
                )
              : {}),
          })
        } else {
          // a continued cell has no position of its own (a table in it): keep the zero-height
          // dashed marker (no hfProps — it can't host header/footer strips)
          gaps.push({ pos, kind: 'cut', metrics })
        }
      }
      return
    }
    // the text a page break opens (its ink top can sit below its line's taller runs);
    // fallback: font-load reflow can leave lineStartAnchor's exact-offset match
    // just outside tolerance; the first line after the cut still gets the gap
    const pos = tableCut ? undefined : cutPosition(b.el, cutOff)
    if (pos == null && !tableCut) {
      // no line starts at or below the cut (the tail of a last empty paragraph, a
      // picture the cut crosses): mark the page turn at its Y, like an in-row cut
      overlayCutAnchors.push({ node: b.el, charOffset: 0, dy: cutOff })
      return
    }
    const placed = columnSpecs.get(b.el)
    if (placed || sideways) {
      if (pad > 0) notesTop = `${5 + pad}px`
      const marginBottom = notesMetrics.marginBottom + pad
      const turn = marginBottom + GAP_BAND + metrics.marginTop - pullUp
      const from = tails.get(b.el) ?? {
        dx: placed
          ? firstColumnDx(secList![slice.section]) - placed.dx - splitIndent(placed.split, 'tail')
          : 0,
        dy: placed ? -placed.dy : 0,
      }
      const tail = { dx: from.dx, dy: from.dy + turn }
      let below = b.el.nextElementSibling
      while (below?.matches('.page-gap, .page-float-host')) below = below.nextElementSibling
      const marginOf = (el: Element | null, side: 'marginTop' | 'marginBottom') =>
        el ? Math.max(0, parseFloat(getComputedStyle(el)[side]) || 0) : 0
      const ownSpace = marginOf(b.el, 'marginBottom')
      const joinPx = Math.min(ownSpace, marginOf(below, 'marginTop'))
      const bottom = b.top + b.height - (b.footnoteExtraPx ?? 0)
      let raisePx = bottom - slice.start
      if (sideways) {
        // the lines stand side by side: the next page's are a page's fill further across
        const across = slice.start - bandStart
        tail.dx += sideways === 'btLr' ? -across : across
        tail.dy += Math.min(used, prevContentH) - bandTop
        // what the pages this paragraph still fills give back (VerticalBlockSpec.trimPx)
        for (const s of slices.slice(k + 1))
          if (s.end <= bottom + 0.5) raisePx -= Math.max(0, s.end - s.start - prevContentH)
      } else raisePx -= (b.spaceAfterPx ?? 0) - ownSpace // the last text's space is not measured
      if (!tableCut) tails.set(b.el, tail)
      gaps.push({
        after: b.el,
        raisePx,
        joinPx,
        tail: pos === undefined ? null : { pos, ...tail },
        boundaryY: slice.start,
        metrics: { ...notesMetrics, marginBottom },
        ...(pullUp > 0.5 ? { pullUp } : {}),
        ...(notes ? { notes, notesKey } : {}),
        ...hfProps,
      })
      markShown()
      return
    }
    // fold the block's offset from the paper edge (page margin + indent) into negative margins so the gap spans exactly the paper width
    const elRect = b.el.getBoundingClientRect()
    if (pad > 0) notesTop = `${5 + pad}px`
    gaps.push({
      pos: pos!,
      boundaryY: slice.start,
      metrics: {
        ...notesMetrics,
        marginBottom: notesMetrics.marginBottom + pad,
        marginLeft: (elRect.left - pmRect.left) / factor - pageLeftOf(nextSec),
        marginRight: (pmRect.right - elRect.right) / factor - pageLeftOf(nextSec),
      },
      ...(pullUp > 0.5 ? { pullUp } : {}),
      ...(notes ? { notes, notesKey } : {}),
      ...hfProps,
    })
    markShown()
  })
  // first page has no gap widget; its floats ride a dedicated zero-height widget at the
  // document start
  if (slices.length > 0) {
    const { box, els, key } = pageFloatsOf(0, 'lead')
    if (els.length > 0) {
      firstPageFloats = {
        els: els.map((make) => make()),
        key: `${key}·${Math.round(box.pageW)}x${Math.round(box.pageH)}·${Math.round(box.marginLeft)}·${Math.round(box.hostLeft ?? 0)}·${Math.round(box.marginTop)}·${Math.round(box.marginBottom)}·${Math.round(box.sectMarginTop)}·${Math.round(box.paperX ?? 0)}`,
      }
    }
  }
  // silently dropped boundaries merge two pages into one giant page — surface them
  const boundaries = slices
    .slice(1)
    .filter((s, k) => s.start !== slices[k].start || s.notes?.[0]?.onward).length
  if (gaps.length - bandCuts + overlayCutAnchors.length !== boundaries)
    console.warn(
      `[pagination] ${gaps.length - bandCuts + overlayCutAnchors.length} page gaps built for ${boundaries} boundaries`,
    )
  // TOC page numbers: the file's cached PAGEREF results are stale (generators
  // write them against a layout that never matches; Word silently refreshes on
  // open, we never write back). Backfill the display from the live layout —
  // DOM-only, inside contenteditable=false subtrees the save path never reads.
  const elementAt = (pos: number) => editor.view.nodeDOM(pos) as HTMLElement | null
  for (const [line, target] of tocTargets(editor, parsed.blocks)) {
    const el = elementAt(target)
    const top = el && blocks.find((b) => b.el === el)?.top
    const pageEl = elementAt(line)?.querySelector('.doc-toc-page')
    if (top == null || !pageEl || slices.length === 0) continue
    // pageAt is 1-based; pageNoTextOf indexes nums/slices 0-based
    const pageIdx = Math.max(0, Math.min(pageAt(slices, top + 1) - 1, slices.length - 1))
    pageEl.textContent =
      chapterOf(editor.state.doc.nodeAt(line)!, parsed.blocks) + pageNoTextOf(pageIdx)
  }
  return firstPageFloats
}
