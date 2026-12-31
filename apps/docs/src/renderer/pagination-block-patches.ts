// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// A pagination pass's per-block patches: split declared-height rows, oversized
// single-line clips and floated-table shifts resolved to their elements, and the
// per-block layout specs (moved out of mountPagination's remeasure pass,
// pagination-controller.ts).
import type { Editor } from '@tiptap/core'
import type { SectionInfo, SectionSettings } from '@gladoffice/docx-engine'
import {
  columnLayoutSpecs,
  mirrorMarginSpecs,
  pageNumbers,
  sectionCharSpaceSpecs,
  sectionGeoms,
  sectionGridPitchSpecs,
  sectionTopMarginSpecs,
  sectionWidthSpecs,
  vAlignShiftSpecs,
  verticalTextSpecs,
  widthPassGate,
  type BlockBox,
  type ColumnBlockPlacement,
  type FloatBox,
  type FloatFlowPatch,
  type FloatSplitPatch,
  type FloatVShiftPatch,
  type OversizeClipPatch,
  type PageSlice,
  type RowFillPatch,
  type SectionHfHeights,
  type WidthPassState,
} from '@gladoffice/docs-core/pagination'
import { DOC_CSS_COMMITTED_EVENT } from '@gladoffice/docs-core/editor/cjk-punct-shrink'
import { setColumnLayout } from '@gladoffice/docs-core/editor/column-layout'
import type { ViewMode } from './doc-state'
import {
  setFloatVShifts,
  setOversizeClips,
  setRowFills,
  type LayoutBatch,
  type PageGapSpec,
} from '@gladoffice/docs-core/editor/pagination-gaps'
import type { BlockIndex } from '@gladoffice/docs-core/pagination-index'

/** What the block patches read from the pass; `gaps` takes the split floating tables' gap spacers. */
interface BlockPatchesInput {
  blocks: BlockBox[]
  blockIndex: BlockIndex
  editor: Editor
  layoutBatch: LayoutBatch
  stage: (name: string) => void
  rowFills: RowFillPatch[]
  oversizeClips: OversizeClipPatch[]
  floatVShifts: FloatVShiftPatch[]
  floatFlows: FloatFlowPatch[]
  floatSplits: FloatSplitPatch[]
  carryGaps: Map<number, number>
  gaps: PageGapSpec[]
}

/** How far each anchor of split floating tables moves down, to begin beside the last part of the
 *  last one, by its place among the blocks; `tableAt` finds a split table there. */
export function splitCarries(
  blocks: BlockBox[],
  splits: FloatSplitPatch[],
  tableAt: (top: number) => number,
): Map<number, number> {
  const carries = new Map<number, number>()
  for (const { blockTop, carryPx } of splits) {
    const bi = tableAt(blockTop)
    const at = bi < 0 ? -1 : blocks.findIndex((bb, i) => i > bi && !bb.floated)
    const anchor = blocks[at]
    if (!anchor) continue
    const carry = blockTop + carryPx - (anchor.top - (anchor.carryAppliedPx ?? 0))
    if (carry > 0.5) carries.set(at, Math.max(carries.get(at) ?? 0, carry))
  }
  return carries
}

/** Apply the slicer's patches. A moved picture band needs another wrap measurement. */
export function applyBlockPatches(input: BlockPatchesInput): boolean {
  const {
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
  } = input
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
    headerPx?: number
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
    return (top: number, taken?: ReadonlySet<BlockBox>): BlockBox | undefined => {
      const k = Math.round(top)
      let hit: { i: number; bb: BlockBox } | undefined
      for (const kk of [k - 1, k, k + 1]) {
        const c = byTop.get(kk)?.find((e) => Math.abs(e.bb.top - top) < 0.5 && !taken?.has(e.bb))
        if (c && (!hit || c.i < hit.i)) hit = c
      }
      return hit?.bb
    }
  }
  const pageRelBlockAt = blockAtTop((bb) => bb.pageRelVyPx !== undefined)
  let pictureBandMoved = false
  // frames side by side share their top: the shifts come in the blocks' order
  const shifted = new Set<BlockBox>()
  for (const f of floatVShifts) {
    const b = pageRelBlockAt(f.blockTop, shifted)
    if (!b?.el) continue
    shifted.add(b)
    floatVEls.push({ el: b.el, dyPx: f.dyPx })
    if (
      b.pageBandOffsetPx !== undefined &&
      Math.abs(f.dyPx - Number(b.el.dataset.tblpDy ?? 0)) >= 0.5
    )
      pictureBandMoved = true
  }
  const floatTableAt = blockAtTop((bb) => Boolean(bb.floatTable))
  for (const { blockTop, headerPx } of floatSplits) {
    const b = headerPx ? floatTableAt(blockTop) : undefined
    if (b?.el) floatVEls.push({ el: b.el, dyPx: 0, headerPx })
  }
  for (const f of floatFlows) {
    const b = floatTableAt(f.blockTop)
    if (b?.el) floatVEls.push({ el: b.el, dyPx: 0, flow: true })
  }
  // split floating table: its anchor paragraph (the next block) starts
  // beside the last portion — a flow spacer carries it past the earlier
  // portions, a gap-sized spacer past the table's in-table gaps
  const tableAt = (top: number) => blockIndex.firstAtTop(top, (bb) => !!bb.el && !!bb.floatTable)
  for (const [at, carryPx] of splitCarries(blocks, floatSplits, tableAt)) {
    const { el } = blocks[at]
    if (el) floatVEls.push({ el, dyPx: 0, carryPx })
  }
  for (const f of floatSplits) {
    const bi = tableAt(f.blockTop)
    const anchor = bi >= 0 ? blocks.find((bb, i) => i > bi && !bb.floated) : undefined
    if (!anchor?.el) continue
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
  return pictureBandMoved
}

/** What the per-block layout specs read from mountPagination and its pass. */
interface LayoutSpecsInput {
  blocks: BlockBox[]
  floats: FloatBox[]
  slices: PageSlice[]
  secList: SectionInfo[] | null
  ends: ReadonlySet<Node | null> | undefined
  hfHs: SectionHfHeights[] | null
  section: SectionSettings
  viewMode: ViewMode
  readMode: boolean
  colMode: 'none' | 'mixed'
  mirrorMargins: boolean
  paperWPx: number
  colWidthPass: WidthPassState
  editor: Editor
  layoutBatch: LayoutBatch
}

/**
 * Per-block widths and translates (mixed columns, vAlign, section widths, docGrid
 * pitch and charSpace, top margins, mirror margins, vertical text), merged into one
 * spec per block and set; returns the lists the follow-up checks read.
 */
export function applyLayoutSpecs(input: LayoutSpecsInput) {
  const {
    blocks,
    floats,
    slices,
    secList,
    ends,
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
  } = input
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
      ? vAlignShiftSpecs(blocks, slices, secList, sectionGeoms(secList, hfHs), floats)
      : []
  // sections whose content width differs from the canvas section: per-block wrap widths
  const secWSpecs =
    viewMode === 'print' && !readMode && secList && hfHs
      ? sectionWidthSpecs(blocks, secList, sectionGeoms(secList, hfHs), paperWPx, ends)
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
      ? verticalTextSpecs(blocks, slices, secList, sectionGeoms(secList, hfHs), floats)
      : []
  // measured before it stood upright: measure again
  const turned = vertSpecs.some((s) => s.vertical && !s.el.classList.contains('doc-vert-block'))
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
      mergedSpecs.set(s.el, prev ? { ...prev, ...s, dx: prev.dx + s.dx, dy: prev.dy + s.dy } : s)
    }
    layoutSpecs = [...mergedSpecs.values()]
  }
  setColumnLayout(editor.view, layoutSpecs, layoutBatch)
  // the punctuation at the line ends was measured for lines of another length
  if (turned) layoutBatch.then(() => document.dispatchEvent(new Event(DOC_CSS_COMMITTED_EVENT)))
  return { colSpecs, colGranted, secWSpecs, vertSpecs, turned, charSpecs }
}
