// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { applyBlockMeta, lineLeadPx } from '../pagination-measure'
import { CapacityWindows, SortedYs } from '../pagination-index'
import {
  computeSectionedSlicesF2,
  insertParityBlanks,
  sectionFirstPages,
} from '../pagination-slices'
import type {
  BlockBox,
  BlockMetaOf,
  PageSlice,
  SectionGeom,
  SliceOutputs,
  TableRowBox,
  LineBox,
} from '../pagination-types'
import {
  type PassResume,
  resumeSeed,
  keepPatchesAbove,
  colWrapRequestsOf,
  fillColWraps,
} from './col-wraps'
import { applyRowNotes, overlayLiveRowFlags, domTableRows, placeRowMarks } from './rows'
import { domLineRects, lineBreakBoundaries } from './anchors'

export function sliceWithLineSplit(
  blocks: BlockBox[],
  geoms: SectionGeom[],
  totalHeight: number,
  zoomFactor: number,
  metaOf?: BlockMetaOf,
  out?: SliceOutputs,
  resume?: PassResume,
): PageSlice[] {
  applyBlockMeta(blocks, metaOf, zoomFactor)
  const outs: SliceOutputs = out ?? {}
  outs.colWrapRequests ??= []
  const prefix = resume ? resume.prevSlices.slice(0, resume.page) : []
  const run = resume ? blocks.slice(resume.block) : blocks
  const seed = resume
    ? { ...resumeSeed(resume.prevSlices, resume.page), block: resume.block }
    : undefined
  let slices = prefix.concat(computeSectionedSlicesF2(run, geoms, totalHeight, outs, seed))
  // re-slicing can surface new candidate blocks (a block pushed to a page top only
  // after an earlier block gained line data) — iterate to a fixed point, bounded.
  // The cascade can run one block per page boundary (a dense two-column grid doc
  // packs tighter on every pass: SAS prod_043 left whole paragraphs unsplit at
  // column bottoms with a bound of 3), so the bound follows the page count.
  const maxPasses = Math.max(3, Math.min(24, slices.length))
  outs.iterations = 1
  outs.fillMs = 0
  outs.sliceRunMs = 0
  sigMemo = new Map()
  try {
    for (let i = 0; i < maxPasses; i++) {
      const t0 = performance.now()
      const changed = fillLineBoxes(run, geoms, zoomFactor, slices, metaOf)
      const wrapped = fillColWraps(run, colWrapRequestsOf(run, slices, geoms, outs), zoomFactor)
      outs.fillMs += performance.now() - t0
      if (!changed && !wrapped) break
      const t1 = performance.now()
      slices = prefix.concat(computeSectionedSlicesF2(run, geoms, totalHeight, outs, seed))
      outs.sliceRunMs += performance.now() - t1
      outs.iterations++
    }
  } finally {
    sigMemo = null
  }
  if (resume?.prevOut) keepPatchesAbove(outs, resume.prevOut, resume.prevSlices[resume.page].start)
  outs.preParity = slices
  return insertParityBlanks(slices, geoms)
}

/**
 * Collect DOM line-box data for pagination candidate blocks (F2 model): blocks that
 * cross a page bound, exceed one page, or were pushed wholesale to a page top (the
 * second pass may pull lines back to the previous page). Other blocks are skipped, so cost is negligible.
 * Table blocks → tableRows (tr boundaries; never cuts into text lines inside cells); text blocks → lineBoxes.
 * Returns whether any block was filled (true means the caller must re-slice).
 */
/**
 * DOM line/row sampling is the hot path of repeated repagination: the set of
 * page-crossing blocks is stable across edits, so raw samples are cached by
 * element identity plus a cheap content/geometry signature. Entries drop with
 * their element (WeakMap) or when the signature stops matching.
 */
const lineSampleCache = new WeakMap<
  HTMLElement,
  {
    sig: string
    boundaries?: number[]
    rows?: TableRowBox[]
    soleLineBottom?: number
    soleLineTop?: number
  }
>()

// webfont loads shift line boxes without changing block height (explicit line
// heights), so the geometry/content signature alone cannot see them
export let lineSampleFontEpoch = 0

export function bumpLineSampleFontEpoch(): void {
  lineSampleFontEpoch++
}
// the DOM does not change inside one slicing call, so its fixed-point iterations
// share the per-element signature reads instead of repeating them
let sigMemo: Map<HTMLElement, string> | null = null

function lineSampleSig(el: HTMLElement, textH: number): string {
  const memoKey = Math.round(textH * 4)
  const memoHit = sigMemo?.get(el)
  if (memoHit && memoHit.startsWith(`${memoKey}:`)) return memoHit.slice(memoHit.indexOf(':') + 1)
  const sig = computeLineSampleSig(el, textH)
  sigMemo?.set(el, `${memoKey}:${sig}`)
  return sig
}

function computeLineSampleSig(el: HTMLElement, textH: number): string {
  // djb2 over the text: equal-length edits must still invalidate
  const text = el.textContent ?? ''
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  // width guards width-only reflows; descendant count guards nested (e.g. table
  // cell) structure changes that keep the direct-child count. A stale miss only
  // costs one re-sample, so quantization errs toward invalidating.
  const w = el.getBoundingClientRect().width
  const nodes = el.getElementsByTagName('*').length
  // justify-shrink decorations move wrap points without changing text, height
  // or (when a decoration migrates between lines) the descendant count (r177)
  let js = 0
  for (const sp of el.querySelectorAll<HTMLElement>('.doc-jshrink')) {
    const per = Math.round((parseFloat(sp.style.wordSpacing) || 0) * -100)
    js = (js * 33 + per + (sp.textContent?.length ?? 0)) | 0
  }
  return `${lineSampleFontEpoch}:${Math.round(textH * 4)}:${Math.round(w * 4)}:${nodes}:${h}:${js}`
}

export function fillLineBoxes(
  blocks: BlockBox[],
  geoms: SectionGeom[],
  zoomFactor: number,
  slices?: PageSlice[],
  metaOf?: BlockMetaOf,
): boolean {
  const geomOf = (s: number) => geoms[Math.max(0, Math.min(s, geoms.length - 1))]
  // cut bounds = page bounds + column bounds of multi-column pages (blocks crossing within a column also need line-level splits)
  const breaks: number[] = []
  // column windows of mixed-column pages and titlePg first pages, by start with
  // a running max end: a block top lies in at most the few windows the back
  // scan visits before the max end drops below it
  const windows: Array<{ start: number; end: number; cap: number }> = []
  ;(slices ?? []).forEach((s, i) => {
    if (i > 0) breaks.push(s.start)
    for (const r of s.regions ?? []) {
      for (const c of r.columns) {
        if (c.start > 0.5) breaks.push(c.start)
        windows.push({ start: c.start, end: c.end, cap: r.height })
      }
    }
  })
  const firsts = sectionFirstPages(slices ?? [])
  slices?.forEach((s, si) => {
    if (!firsts[si]) return
    const fc = geomOf(s.section)?.firstContentHeight
    if (fc !== undefined) windows.push({ start: s.start, end: s.end, cap: fc })
  })
  const capWindows = new CapacityWindows(windows)
  const breakYs = new SortedYs(breaks)
  let changed = false
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]
    if (!block.el || block.lineBoxes || block.tableRows) continue
    // Anchored textbox/shape blocks are atomic like Word shapes: their inner
    // text lines (usually inside fixed, clipped boxes) are not page-break
    // points. Left line-less, an over-page block places whole and overlaps the
    // bottom margin; the next block turns the page (Word-like shape overflow).
    if (
      block.el.classList.contains('doc-protected-textboxes') ||
      block.el.classList.contains('img-wrap-band')
    )
      continue
    const contentH = geomOf(block.section ?? 0)?.contentHeight ?? 0
    if (contentH <= 0) continue
    const bottom = block.top + block.height
    const crossing = breakYs.hasBetween(block.top, bottom)
    const atPageTop = breakYs.hasNear(block.top, 0.5)
    // region-aware capacity: a block in a mixed-column page's later region has
    // only the region's height, not the full page — a table there must get row
    // data even when its height fits a page (otherwise the first pass places
    // it whole as an "over-page" block and the collapse becomes a fixed point:
    // the ANSI table after a 3-col region). A block on a
    // section's FIRST page likewise has only the titlePg capacity.
    const capH = capWindows.capAt(block.top, contentH)
    // A continuous close may cut anywhere in this section, including inside
    // paragraphs that the provisional whole-block balance never crosses.
    const si = block.section ?? 0
    const closing = geoms[si + 1]
    const balances =
      (geomOf(si)?.cols ?? 1) > 1 && closing && !closing.forceBreak && !closing.colBreakStart
    // a block already carrying the renderer-baked oversize clip measures at the
    // clipped (fitting) height, so it must bypass the fit gates to re-qualify —
    // otherwise the flag drops, the clip clears, and the layout oscillates
    const clipMarked = block.el.dataset.oversizeClip !== undefined
    if (
      !clipMarked &&
      block.height <= capH &&
      !crossing &&
      !atPageTop &&
      !balances &&
      // a mid-paragraph page or column break splits the block at a line boundary
      !block.innerBreaks?.length &&
      !block.innerColBreaks?.length &&
      // chain anchors always need line/row data: the chain only keeps with the
      // anchor's first line(s)/row, so the whole-block height is misleading
      !(i > 0 && blocks[i - 1].keepNext && !block.keepNext)
    )
      continue
    // a protected image block is atomic like a shape: the tiny lead line its
    // anchor marker / leading spaces form is not a page-break point (cutting
    // there left a sliver strip of a page-crossing photo behind). Over-page
    // images still fall through for the oversize-clip flag.
    if (!clipMarked && block.el.classList.contains('doc-protected-image') && block.height <= capH)
      continue

    // line boxes tile only the text area (block height includes the merged-in
    // space-after, any folded-in leading space-before, and the footnote
    // reservation, none of which lines may cover)
    const textH =
      block.height -
      (block.spaceAfterPx ?? 0) -
      (block.spaceBeforePx ?? 0) -
      (block.footnoteExtraPx ?? 0)
    const sig = lineSampleSig(block.el, textH)
    const cached = lineSampleCache.get(block.el)
    const hit = cached?.sig === sig ? cached : null

    if (block.el.querySelector('tr')) {
      // flags mutate the rows, so cached rows are cloned per use
      const rows = hit?.rows
        ? hit.rows.map((r) => ({ ...r }))
        : domTableRows(block.el, textH, zoomFactor)
      if (!hit?.rows) lineSampleCache.set(block.el, { sig, rows: rows.map((r) => ({ ...r })) })
      overlayLiveRowFlags(block.el, rows)
      if (rows.length > 0) {
        const { tableRowFlags: flags, footnoteBands: bands } =
          metaOf?.(block.docxIndex, block.el) ?? {}
        if (flags)
          rows.forEach((r, i) => {
            // Editable native tables publish an explicit live value on each tr;
            // it must beat the source XML so turning repetition off takes effect
            // before the document is saved and reopened.
            if (r.isHeader === undefined && flags[i]?.isHeader) r.isHeader = true
            if (r.cantSplit === undefined && flags[i]?.cantSplit) r.cantSplit = true
            if (flags[i]?.keepNext) r.keepNext = true
            if (flags[i]?.minHPx) r.minHPx = flags[i].minHPx
          })
        if (bands) applyRowNotes(block.el, rows, bands)
        if (block.noteBands) placeRowMarks(block.el, block.noteBands)
        block.tableRows = rows
        // a last row that keeps with the next paragraph chains the table to the block after
        // it, like a keepNext paragraph (docs-word-fidelity.md 4, Rec2013_023 appendix B)
        if (rows[rows.length - 1].keepNext) block.keepNext = true
        changed = true
      }
      continue
    }
    if (block.lineLeadPx === undefined) {
      block.lineLeadPx = lineLeadPx(block.el)
      if (block.lineLeadPx > 0.5) changed = true
    }
    // synthesized over-page cuts below mutate the list, so cached entries are copied out
    let boundaries: number[]
    let soleLineBottom: number | undefined
    let soleLineTop: number
    if (hit?.boundaries) {
      boundaries = [...hit.boundaries]
      soleLineBottom = hit.soleLineBottom
      soleLineTop = hit.soleLineTop ?? 0
    } else {
      const lines = domLineRects(block.el, zoomFactor)
      boundaries = lineBreakBoundaries(lines)
      soleLineBottom = lines.length === 1 ? lines[0].bottom : undefined
      soleLineTop = lines.length === 1 ? lines[0].offset : 0
      lineSampleCache.set(block.el, {
        sig,
        boundaries: [...boundaries],
        ...(soleLineBottom !== undefined ? { soleLineBottom, soleLineTop } : {}),
      })
    }
    // what is too much for the page is its footnote, which goes on on the next
    if (boundaries.length === 0 && block.footnoteExtraPx && textH <= capH) {
      block.lineBoxes = tileBoxes([], textH)
      changed = true
      continue
    }
    // sole line taller than the column (oversized inline picture): no break
    // points exist, so flag the block for the atomic page-bottom clip instead
    // of cutting (Word overflow-clips the line; see the placement branch).
    // Any excess counts, even a sub-pixel one: cutting it would leave an
    // ink-less tail slice that opens a blank page. A block already clipped
    // measures at the capacity, so only its unclipped line extent can tell.
    // A text line counts by its own height: a short line pushed under a
    // page-tall float ends below the capacity too, but it belongs at the next
    // page top (the synthesized cut below), not under the clip.
    if (boundaries.length === 0 && soleLineBottom !== undefined) {
      const replaced = replacedSoleLine(block.el)
      const overCap = !replaced
        ? soleLineBottom - soleLineTop > capH + 0.5
        : clipMarked
          ? soleLineBottom > capH - 0.01
          : soleLineBottom > capH + 0.5 || block.height - (block.spaceAfterPx ?? 0) > capH + 0.01
      if (overCap) {
        if (block.oversizeLineH !== soleLineBottom) {
          block.oversizeLineH = soleLineBottom
          changed = true
        }
        continue
      }
      // the space above a line pushed under a page-tall float is ink-less lead:
      // the page bottom swallows it and the line opens the next page (Word).
      // Cutting it at page height would push the lead whole instead.
      if (!replaced && soleLineTop > 0.5 && block.height > contentH) {
        const boxes = tileBoxes([soleLineTop], textH)
        boxes[0].lead = true
        block.lineBoxes = boxes
        changed = true
        continue
      }
    }
    if (boundaries.length === 0 && block.height > contentH) {
      // over-page block with no in-flow lines at all (floated/absolute content):
      // synthesize cut points at page height, equivalent to hard pixel cuts;
      // a sub-pixel remainder is not a slice
      for (let y = contentH; y < block.height - 1; y += contentH) boundaries.push(y)
    }
    // a leading page break's line has no text rect, so its cut (the first text
    // line's ink top) lands inside the first sampled line box: make it a boundary
    for (const y of block.innerBreaks ?? []) {
      if (y > 0.5 && y < textH - 0.5 && (boundaries.length === 0 || y < boundaries[0] - 1.5))
        boundaries.unshift(y)
    }
    if (boundaries.length > 0) {
      block.lineBoxes = tileBoxes(boundaries, textH)
      changed = true
    }
  }
  return changed
}

function replacedSoleLine(el: HTMLElement): boolean {
  if (el.classList.contains('doc-protected-image') || el.classList.contains('doc-protected-chart'))
    return true
  return el.querySelector('img') !== null && !(el.textContent ?? '').trim()
}

/** Boundary list (excluding 0) → line boxes tiling the block height (heights are adjacent-boundary diffs; the first box starts at 0) */
export function tileBoxes(boundaries: number[], blockHeight: number): LineBox[] {
  const tops = [0, ...boundaries.filter((b) => b > 0.5 && b < blockHeight)]
  return tops.map((top, i) => ({
    offsetInBlock: top,
    height: (i + 1 < tops.length ? tops[i + 1] : blockHeight) - top,
  }))
}
