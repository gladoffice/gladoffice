// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { HeaderFooter, SectionInfo } from '@gladoffice/docx-engine'

import {
  appendEndnotesBlock,
  appendFloatSpillBlock,
  pageTextEnds,
  effectiveBottomPx,
  effectiveHfRefs,
  effectiveTopPx,
  measureBlocks,
  markTableSeamSlices,
  paperWidthPx,
  pinnedFloatPage,
  anchorBoxLift,
  applyLeadSpills,
  applyLiftTops,
  anchorShiftPx,
  sectionFirstPages,
  sectionGeoms,
  sectionVertical,
  rowSplitCss,
  sliceWithLineSplit,
  type FloatBox,
  type PageNoteItem,
  type PageSlice,
  type SectionGeom,
  type SectionHfHeights,
  type SliceOutputs,
} from '@gladoffice/docs-core/pagination'
import { PRINT_LINES_EVENT } from '@gladoffice/docs-core/editor/shrink-view'
import { flowRects } from '@gladoffice/docs-core/upright-rects'

import {
  hfHeaderGeom,
  FOOTNOTE_SEPARATOR_H,
  noteSeparatorPx,
} from '@gladoffice/docs-core/line-metrics'

import { hfReservedHeightPx } from '@gladoffice/docs-core/editor/hf-dom'
import { twipsToPx } from './units'
import {
  type CommentSpot,
  type RevSpot,
  measureCommentSpots,
  measureRevisionSpots,
  type CloneChild,
  shouldPruneClones,
  cloneBlockHtml,
  hoistWindow,
  hoistPaperClamp,
  hoistSlotOf,
  extendVerticalClones,
  verticalPageCss,
  leadLeakCss,
  tablesApartCss,
} from './pagination-preview-model'
import type { PreviewProps } from './pagination-preview-props'
import type { LayoutFields } from '@gladoffice/docs-core/layout-fields'
import { NO_LAYOUT_FIELDS, domLayoutFields } from './layout-fields-pass'
export function emptyPreview(sections: SectionInfo[]) {
  return {
    slices: [] as PageSlice[],
    splitCss: '',
    vertCss: '',
    leakCss: '',
    pageNotes: [] as PageNoteItem[][],
    textEnds: [] as number[],
    endnotesTop: null as number | null,
    html: '',
    cloneKids: null as CloneChild[] | null,
    secs: sections,
    /** the canvas's column width where its blocks carry their section's: the pages are
     *  measured at it, so every clone must be laid out at it or its lines leave the windows */
    flowW: null as number | null,
    commentSpots: [] as CommentSpot[],
    revSpots: [] as RevSpot[],
    fields: NO_LAYOUT_FIELDS as LayoutFields,
  }
}
export function snapshotPreview(props: PreviewProps) {
  const {
    source,
    section,
    canvasTop,
    sections,
    sectionEnds,
    hfParts,
    colMode,
    hf,
    blockMetaOf,
    pageFootnotesOf,
    endnoteItems,
    resolveHf,
    clearPageGaps,
    comments,
    anchorBlocks,
    revisionView,
  } = props
  const state = emptyPreview(props.sections)
  const canvasContentW = twipsToPx(section.pageWidth - section.marginLeft - section.marginRight)

  const pm = source
  if (!pm) return state
  clearPageGaps?.()
  // Measure at zoom 1: CSS zoom rounds every box to device pixels, so dividing
  // zoomed rects by the factor drifts from the zoom-1 clones the pages render
  // (a long table accumulates rows of error — repeated headers overprint the
  // first data row and page cuts land mid-row). Neutralizing the canvas zoom
  // for the snapshot makes measurement and clone layout share one geometry.
  const zoomHost = pm.closest<HTMLElement>('.doc-zoom')
  const savedZoom = zoomHost?.style.zoom ?? ''
  if (zoomHost) zoomHost.style.zoom = '1'
  const factor = 1
  // switch the columned canvas to the single-flow measuring state (block translates
  // off), matching engine column-flow
  // coordinates. vAlign documents carry the same visual translates on the canvas
  // (vAlignShiftSpecs) and the preview applies its own vOffset, so they must be
  // neutralized here too or the shifted rects double-apply.
  const measureNeutralize =
    colMode !== 'none' ||
    section.vAlign === 'center' ||
    section.vAlign === 'bottom' ||
    sections.some(
      (s) =>
        s.settings.vAlign === 'center' ||
        s.settings.vAlign === 'bottom' ||
        sectionVertical(s.settings),
    )
  const wasMeasuring = pm.classList.contains('measuring-columns')
  if (measureNeutralize) pm.classList.add('measuring-columns')
  try {
    pm.dispatchEvent(new Event(PRINT_LINES_EVENT))
    const origin = pm.getBoundingClientRect().top + canvasTop * factor
    const ends = sectionEnds(sections.length)
    const { blocks, totalHeight, floats } = measureBlocks(pm, origin, factor, ends)
    if (pm.querySelector(':scope > .doc-col-block[style*="--doc-content-w"]')) {
      const canvas = sections[0]?.settings ?? section
      state.flowW =
        paperWidthPx(sections, canvas) - twipsToPx(canvas.marginLeft + canvas.marginRight)
    }
    const withEndnotes = appendEndnotesBlock(
      blocks,
      totalHeight,
      endnoteItems ?? [],
      FOOTNOTE_SEPARATOR_H,
    )
    // floating boxes below the flow end still need pages to land on; bottom-
    // margin overhang stays on the page (same allowance as the canvas)
    const lastSec = sections.length > 0 ? sections[sections.length - 1].settings : section
    const flowWithFloats = appendFloatSpillBlock(
      blocks,
      withEndnotes?.totalHeight ?? totalHeight,
      floats,
      lastSec ? twipsToPx(lastSec.marginBottom) : 0,
    )
    const flowH = flowWithFloats ?? withEndnotes?.totalHeight ?? totalHeight
    state.endnotesTop = withEndnotes?.top ?? null
    let computed: PageSlice[]
    const splitOut: SliceOutputs = { rowSplits: [] }
    const noteSepPx = noteSeparatorPx(props.parsed, section.docGrid)
    /** flow-coordinate bottom of page i's clip window (the last page opens to full capacity unless vertically aligned) */
    let winEndOf: (s: PageSlice, i: number) => number
    let liveGeoms: SectionGeom[] = []
    let liveHfHs: SectionHfHeights[] = []
    if (sections.length > 0) {
      // each section's default-variant header/footer estimated heights → body push-down (matching the canvas)
      const refs = effectiveHfRefs(sections)
      const hfHs: SectionHfHeights[] = sections.map((s, i) => {
        const set = s.settings
        const w = twipsToPx(set.pageWidth - set.marginLeft - set.marginRight)
        const pick = (kind: 'header' | 'footer'): HeaderFooter | null => {
          if (resolveHf) return resolveHf(sections, i, kind, 'default').value
          if (i === sections.length - 1) return kind === 'header' ? hf.header : hf.footer
          const rId = refs[i]?.[kind]?.default
          const part = rId ? hfParts[rId] : undefined
          return part
            ? { text: part.text, pageNumber: part.hasPageNumber, paras: part.paras }
            : null
        }
        const imagesOf = (kind: 'header' | 'footer') => {
          if (resolveHf) return resolveHf(sections, i, kind, 'default').images
          const rId = refs[i]?.[kind]?.default
          const fromPart = rId ? hfParts[rId]?.images : undefined
          if (fromPart?.length) return fromPart
          return i === sections.length - 1 ? hf.images?.[kind] : undefined
        }
        // titlePg first-page variant heights: the section's first page renders
        // these strips (hfFor), so its slice capacity must match or the taller
        // variant's push-down clips slice content off the page (prod100r4/43)
        const firstPart = (kind: 'header' | 'footer') => {
          if (resolveHf) return resolveHf(sections, i, kind, 'first').value
          const rId = refs[i]?.[kind]?.first
          const part = rId ? hfParts[rId] : undefined
          return part
            ? { text: part.text, pageNumber: part.hasPageNumber, paras: part.paras }
            : null
        }
        const firstImagesOf = (kind: 'header' | 'footer') => {
          if (resolveHf) return resolveHf(sections, i, kind, 'first').images
          const rId = refs[i]?.[kind]?.first
          return rId ? hfParts[rId]?.images : undefined
        }
        return {
          headerPx: hfReservedHeightPx(
            'header',
            pick('header'),
            w,
            imagesOf('header'),
            hfHeaderGeom(set),
          ),
          footerPx: hfReservedHeightPx('footer', pick('footer'), w, imagesOf('footer')),
          // a single-section preview follows the live "different first page"
          // toggle (hfFor), so its first-page geometry must too
          ...((sections.length === 1 ? hf.titlePg : s.titlePg)
            ? {
                firstHeaderPx: hfReservedHeightPx(
                  'header',
                  firstPart('header'),
                  w,
                  firstImagesOf('header'),
                  hfHeaderGeom(set),
                ),
                firstFooterPx: hfReservedHeightPx(
                  'footer',
                  firstPart('footer'),
                  w,
                  firstImagesOf('footer'),
                ),
              }
            : {}),
        }
      })
      const geoms = sectionGeoms(sections, hfHs)
      for (const g of geoms) g.noteSepPx = noteSepPx
      liveGeoms = geoms
      liveHfHs = hfHs
      // when the canvas column layout is inactive, measure as full-width single flow; the geometry drops column flow to match
      if (colMode === 'none') for (const g of geoms) if (g.cols) g.cols = undefined
      computed = sliceWithLineSplit(blocks, geoms, flowH, factor, blockMetaOf, splitOut)
      const firsts = sectionFirstPages(computed)
      const last = computed.length - 1
      winEndOf = (s, i) => {
        const g = geoms[Math.min(s.section, geoms.length - 1)]
        const cap = (firsts[i] ? g?.firstContentHeight : undefined) ?? g?.contentHeight ?? flowH
        const vAlign = sections[Math.min(s.section, sections.length - 1)]?.settings.vAlign
        const full = i === last && vAlign !== 'center' && vAlign !== 'bottom'
        return full ? s.start + cap : Math.min(s.end, s.start + cap)
      }
    } else {
      const contentH =
        twipsToPx(section.pageHeight) -
        effectiveTopPx(
          section,
          hfReservedHeightPx(
            'header',
            hf.header,
            canvasContentW,
            hf.images?.header,
            hfHeaderGeom(section),
          ),
        ) -
        effectiveBottomPx(
          section,
          hfReservedHeightPx('footer', hf.footer, canvasContentW, hf.images?.footer),
        )
      // titlePg: the first page renders the first-page header/footer variant
      // (hfFor), so it gets its own capacity
      const firstContentH = hf.titlePg
        ? twipsToPx(section.pageHeight) -
          effectiveTopPx(
            section,
            hfReservedHeightPx(
              'header',
              hf.headerFirst,
              canvasContentW,
              hf.images?.headerFirst,
              hfHeaderGeom(section),
            ),
          ) -
          effectiveBottomPx(
            section,
            hfReservedHeightPx('footer', hf.footerFirst, canvasContentW, hf.images?.footerFirst),
          )
        : undefined
      computed = sliceWithLineSplit(
        blocks,
        [
          {
            contentHeight: contentH,
            noteSepPx,
            forceBreak: false,
            ...(firstContentH !== undefined ? { firstContentHeight: firstContentH } : {}),
          },
        ],
        flowH,
        factor,
        blockMetaOf,
        splitOut,
      )
      const last = computed.length - 1
      winEndOf = (s, i) => {
        const cap = i === 0 ? (firstContentH ?? contentH) : contentH
        const full = i === last && section.vAlign !== 'center' && section.vAlign !== 'bottom'
        return full ? s.start + cap : Math.min(s.end, s.start + cap)
      }
    }
    markTableSeamSlices(computed, blocks)
    // anchor-shifted textbox wrappers paint off their flow slot: the owning
    // page hides the ride-along copies and its boxes are shifted back inside
    // that page's window (Word keeps a box on its anchor's page)
    for (const b of blocks) {
      const el = b.el
      if (!el?.dataset.anchorDy) continue
      const pg = pinnedFloatPage(computed, b.top)
      el.dataset.pinPage = String(pg)
      const slice = computed[pg]
      // column windows and repeated table headers reshape the clip: no lift there
      if (slice.regions || slice.repeatHeader) {
        el.style.removeProperty('--pv-anchor-lift')
        continue
      }
      const paintTop = b.top + (b.leadFoldPx ?? 0) + anchorShiftPx(el)
      const wrapTop = el.getBoundingClientRect().top
      let top = Infinity
      let bottom = -Infinity
      for (const box of el.querySelectorAll<HTMLElement>(':scope > .doc-textbox')) {
        const r = box.getBoundingClientRect()
        const boxTop = paintTop + (r.top - wrapTop) / factor
        top = Math.min(top, boxTop)
        bottom = Math.max(bottom, boxTop + r.height / factor)
      }
      const lift = top <= bottom ? anchorBoxLift(top, bottom, slice.start, winEndOf(slice, pg)) : 0
      if (Math.abs(lift) > 0.5) el.style.setProperty('--pv-anchor-lift', `${lift}px`)
      else el.style.removeProperty('--pv-anchor-lift')
    }
    // stamp each page-pinned box's owning page on its canvas wrapper before
    // cloning so the per-page CSS rules can hide the copies on other pages
    for (const f of floats) {
      if (f.pinned) {
        const wrap = f.el.closest<HTMLElement>('.doc-protected-pagepinned')
        if (wrap) wrap.dataset.pinPage = String(pinnedFloatPage(computed, f.anchorTop))
      } else if (f.pageRelV) {
        // page-relative V boxes ride every clone too (absolute boxes ignore
        // the pv-clip overflow): nearby pages showed visible duplicates —
        // a cover band re-painted over the TOC two pages later (real_run2/69).
        // Stamped per box: sibling boxes of one anchor can own different pages.
        f.el.dataset.pinPage = String(pinnedFloatPage(computed, f.anchorTop))
      }
    }
    // wrappers whose every box is page-relative V get un-positioned in the
    // preview (like pinned covers): the boxes escape the pv-clip — sized to
    // the page's flow content, it cut a page-bottom cover band clean off —
    // and resolve against the page box at their page-relative offsets
    for (const f of floats) {
      if (!f.pageRelV) continue
      const wrap = f.el.closest<HTMLElement>(
        '.doc-protected-floating, .doc-img-float, .doc-anchor-origin',
      )
      if (!wrap) continue
      const boxes = Array.from(
        wrap.querySelectorAll<HTMLElement>(
          ':scope > .doc-textbox, :scope > .doc-img-wrap, :scope .doc-inline-img-anchor > img',
        ),
      )
      // static siblings (an inline drawing sharing the paragraph) neither
      // need the shared containing block nor ride the page-margin translate:
      // only absolutely positioned siblings gate the un-positioning
      const absBoxes = boxes.filter((b) =>
        /position:\s*absolute/.test(b.getAttribute('style') ?? ''),
      )
      if (absBoxes.length > 0 && absBoxes.every((b) => b.dataset.pageRelV === '1')) {
        wrap.dataset.pvPagerel = '1'
      } else {
        delete wrap.dataset.pvPagerel
      }
    }
    // paragraph-anchored floats spilling past their page's flow window: the
    // pv-clip cuts them on the owning page and the next page's window
    // repaints the spilled part at its top (all windows share one flow
    // clone). Un-position the wrapper so the boxes escape the clip and
    // re-pin to the page box at the anchor's content-area Y; the stamped
    // owning page lets other clones hide the ride-along copies.
    for (const el of pm.querySelectorAll<HTMLElement>('[data-pv-hoist]')) {
      delete el.dataset.pvHoist
      delete el.dataset.pvHoistSlot
      delete el.dataset.pinPage
      el.style.removeProperty('--pv-hoist-dy')
    }
    // the hoist translate uses each page's own top margin (a titlePg first page
    // renders the first-variant header), so the paper clamp must too
    const hoistFirsts = sectionFirstPages(computed)
    const hoistPageTopPx = (pg: number, section: number): number => {
      const first = liveHfHs[section]?.firstHeaderPx
      return hoistFirsts[pg] && first !== undefined && sections[section]
        ? effectiveTopPx(sections[section].settings, first)
        : (liveGeoms[section]?.topPx ?? 0)
    }
    const wrapFloats = new Map<HTMLElement, FloatBox[]>()
    for (const f of floats) {
      const wrap = f.el.closest<HTMLElement>('.doc-protected-floating, .doc-img-float')
      if (!wrap) continue
      const list = wrapFloats.get(wrap)
      if (list) list.push(f)
      else wrapFloats.set(wrap, [f])
    }
    for (const [wrap, wfs] of wrapFloats) {
      // pinned / page-relative wrappers already position against the page
      if (wrap.dataset.pvPagerel === '1' || wrap.classList.contains('doc-protected-pagepinned'))
        continue
      if (!wfs.every((f) => !f.pinned && !f.pageRelV)) continue
      // the hoist CSS re-pins against the page box, so each slot (left px,
      // left:50%, right:0) gets its own column-to-page correction
      const slot = hoistSlotOf(wfs[0])
      if (!slot || !wfs.every((f) => hoistSlotOf(f) === slot)) continue
      const pg = pinnedFloatPage(computed, wfs[0].anchorTop)
      const slice = computed[pg]
      // a vertical-text page's window is the whole body height: nothing on it needs the hoist
      if (!slice || slice.repeatHeader || liveGeoms[slice.section]?.vertical) continue
      const win = hoistWindow(slice, wfs[0].anchorTop)
      if (!win) continue
      // in a multi-column region only page-relative X boxes re-pin to the
      // page (the column clone shifts and clips them); column-relative boxes
      // stay with their column, whose left the page has no way to restore
      const pageRelX = wfs.every((f) => f.el.dataset.pageRelX === '1')
      if (win.multiCol && !pageRelX) continue
      const spills = wfs.some((f) => f.top + f.height > win.end + 1 || f.top < win.start - 1)
      if (!spills && !win.multiCol) continue
      wrap.dataset.pvHoist = '1'
      wrap.dataset.pvHoistSlot = slot
      wrap.dataset.pinPage = String(pg)
      const dy = hoistPaperClamp(
        win.dy,
        hoistPageTopPx(pg, slice.section),
        wfs.map((f) => f.top - f.anchorTop),
      )
      wrap.style.setProperty('--pv-hoist-dy', `${dy}px`)
    }
    applyLiftTops(computed, blocks)
    applyLeadSpills(computed, blocks, liveGeoms)
    state.splitCss = rowSplitCss(splitOut.rowSplits ?? [], blocks, computed)
    state.vertCss = liveGeoms.some((g) => g.vertical)
      ? verticalPageCss(blocks, computed, sections, liveGeoms, floats)
      : ''
    state.leakCss = [leadLeakCss(blocks, computed), tablesApartCss(blocks, computed)].join('\n')
    state.slices = computed
    state.fields = domLayoutFields(blocks, computed, props.parsed.styles, hfParts)
    state.pageNotes = pageFootnotesOf ? pageFootnotesOf(blocks, computed) : []
    if (props.parsed.footnoteProps?.pos === 'beneathText')
      state.textEnds = pageTextEnds(blocks, computed)
    // comment anchors, measured in the same neutralized geometry as the blocks;
    // content-relative X: the pm element is the padded .doc-page, but the
    // preview clones strip that padding and sit inside the sheet's own
    const pmContentLeft =
      pm.getBoundingClientRect().left + (parseFloat(getComputedStyle(pm).paddingLeft) || 0)
    state.commentSpots =
      comments && comments.length > 0
        ? measureCommentSpots(pm, comments, anchorBlocks, origin, factor, pmContentLeft)
        : []
    state.revSpots = revisionView
      ? measureRevisionSpots(revisionView, pm, anchorBlocks, origin, factor, pmContentLeft)
      : []
    // Per-page full clones explode on large documents (pages × doc DOM →
    // renderer OOM / "Promise was collected" during printToPDF). Past the
    // budget, snapshot per-block geometry and render pruned windows instead.
    const kidEls = Array.from(pm.children) as HTMLElement[]
    if (shouldPruneClones(computed.length, pm.getElementsByTagName('*').length)) {
      const metas: CloneChild[] = []
      let gapAccum = 0
      const read = flowRects(pm)
      for (const el of kidEls) {
        const rect = read(el.getBoundingClientRect())
        if (el.classList.contains('page-gap') || el.classList.contains('page-float-host')) {
          gapAccum += rect.height
          continue
        }
        if (el.classList.contains('page-float-carry')) continue
        let innerGap = 0
        for (const g of el.querySelectorAll('.page-gap-inline'))
          innerGap += g.getBoundingClientRect().height
        const cs = window.getComputedStyle(el)
        const vTop = (rect.top - anchorShiftPx(el) * factor - origin - gapAccum) / factor
        const h = (rect.height - innerGap) / factor
        // a CSS float's in-table gaps grow only the float's own box (measureBlocks)
        const cssFloat =
          (el.classList.contains('doc-table-float-left') ||
            el.classList.contains('doc-table-float-right')) &&
          !el.classList.contains('doc-table-float-flow')
        if (!cssFloat) gapAccum += innerGap
        metas.push({
          html: cloneBlockHtml(el),
          vTop,
          vBottom: vTop + h,
          mt: el.matches('.doc-vert-block:not(.doc-vert-lead)') ? 0 : parseFloat(cs.marginTop) || 0,
          mb: parseFloat(cs.marginBottom) || 0,
          zero: rect.height <= 0,
          vertical: el.classList.contains('doc-vert-block'),
        })
      }
      extendVerticalClones(metas)
      state.cloneKids = metas
      state.html = ''
    } else {
      state.cloneKids = null
      state.html = Array.from(pm.children, (c) => cloneBlockHtml(c as HTMLElement)).join('')
    }
  } finally {
    if (measureNeutralize) pm.classList.toggle('measuring-columns', wasMeasuring)
    if (zoomHost) zoomHost.style.zoom = savedZoom
  }
  return state
}
