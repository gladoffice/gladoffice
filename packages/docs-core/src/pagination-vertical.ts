// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Placement on vertically aligned pages and of the blocks of vertical-text sections.
import type { SectionInfo, TextFlowDirection } from '@gladoffice/docx-engine'

import { blockInlineExtraPx, sectionColGeom, sectionVertical } from './pagination-sections'
import { pinnedFloatPage } from './pagination-slices'
import type {
  BlockBox,
  ColumnBlockPlacement,
  FloatBox,
  NoteFlow,
  PageNoteItem,
  PageSlice,
  SectionGeom,
} from './pagination-types'

/**
 * sectPr w:vAlign (center/bottom) page shifts: blocks of a vertically aligned
 * page translate down into the page's free space — purely visual, through the
 * same decoration channel as column placement (the page band already spans the
 * full page height, so shifted blocks stay inside their page). 'both'
 * (justified) keeps top alignment, as does a page where a block crosses either
 * boundary (shifting one half of a split block would tear it) and multi-column
 * pages. The paragraphs that only carry floating drawings are no blocks, but move too.
 */
export function vAlignShiftSpecs(
  blocks: BlockBox[],
  slices: PageSlice[],
  sections: SectionInfo[],
  geoms: SectionGeom[],
  floats: FloatBox[] = [],
): ColumnBlockPlacement[] {
  const specs: ColumnBlockPlacement[] = []
  if (!sections.some((s) => s.settings.vAlign === 'center' || s.settings.vAlign === 'bottom'))
    return specs
  const carriers = floatCarriers(floats, slices)
  for (const b of blocks) if (b.el) carriers.delete(b.el)
  for (const [i, slice] of slices.entries()) {
    const va = sections[slice.section]?.settings.vAlign
    if (va !== 'center' && va !== 'bottom') continue
    // vertical-text pages: contentHeight is the sideways fill, not free vertical space
    if (slice.regions || geoms[slice.section]?.vertical) continue
    const colH = geoms[slice.section]?.contentHeight ?? 0
    const free = colH - (slice.end - slice.start)
    if (free < 1) continue
    const dy = va === 'center' ? free / 2 : free
    const page: ColumnBlockPlacement[] = []
    let whole = true
    for (const b of blocks) {
      if (b.top + b.height <= slice.start + 0.5) continue
      if (b.top >= slice.end - 0.5) break
      if (b.top < slice.start - 0.5 || b.top + b.height > slice.end + 2) {
        whole = false
        break
      }
      if (!b.el || (b.floated && b.pageRelVyPx !== undefined)) continue
      page.push({ el: b.el, dx: 0, dy })
    }
    if (!whole) continue
    specs.push(...page)
    for (const [el, carrier] of carriers) if (carrier.page === i) specs.push({ el, dx: 0, dy })
  }
  return specs
}

/**
 * Where a block of a vertical-text page paints: `off` is its flow offset from
 * the page start (negative for a paragraph continued from the previous page).
 * tbRl/tbRlV fill from the right edge, btLr from the left; the translate lifts
 * the block's flow position back to the page top.
 */
export function verticalBlockShift(
  mode: TextFlowDirection,
  fillWidthPx: number,
  off: number,
  b: BlockBox,
): { dx: number; dy: number } {
  const from = off + (b.leadFoldPx ?? 0)
  return { dx: mode === 'btLr' ? from : fillWidthPx - from - verticalExtentPx(b), dy: 0 - off }
}

const FLOAT_CARRIER = '.doc-protected-floating, .doc-img-float'

/** The words of a paragraph that also carries floating boxes. */
export const besideBoxes = (el: HTMLElement) =>
  el.querySelector<HTMLElement>(':scope > .doc-textbox-stray')

/** The paragraphs that carry floating drawings, each with its page and its place in the flow. */
function floatCarriers(floats: FloatBox[], slices: PageSlice[]) {
  const carriers = new Map<HTMLElement, { page: number; top: number }>()
  for (const { el, anchorTop: top } of floats) {
    const carrier = el.closest<HTMLElement>(FLOAT_CARRIER)
    if (carrier) carriers.set(carrier, { page: pinnedFloatPage(slices, top), top })
  }
  return carriers
}

/**
 * The paragraphs that only carry floating drawings on vertical-text pages, which are no vertical
 * text: each one's page and the shift that takes its drawings to the page's text area.
 */
export function verticalFloatCarriers(
  floats: FloatBox[],
  slices: PageSlice[],
  geoms: SectionGeom[],
): Map<HTMLElement, { page: number; dy: number }> {
  const carriers = new Map<HTMLElement, { page: number; dy: number }>()
  for (const [el, { page, top }] of floatCarriers(floats, slices)) {
    const slice = slices[page]
    if (
      el.dataset.band &&
      !el.dataset.bandKeep &&
      !el.querySelector(':scope > .doc-textbox ~ .doc-textbox')
    )
      continue
    if (!besideBoxes(el) && slice && geoms[slice.section]?.vertical)
      carriers.set(el, { page, dy: slice.start - top })
  }
  return carriers
}

/**
 * Where notes of vertical text stand on the page: as high as its lines are long, `from` px
 * across the text area from the side the lines begin at.
 */
export function verticalNotesBox(
  flow: NoteFlow,
  page: { left: number; top: number; fill: number },
  from: number,
  thickness: number,
): { left: number; top: number; width: number; height: number } {
  return {
    left: page.left + (flow.mode === 'btLr' ? from : page.fill - from - thickness),
    top: page.top,
    width: thickness,
    height: flow.linePx,
  }
}

/**
 * Cuts the footnotes that run past their page (PageSlice.noteOverPx) at the end of a line; what
 * is left of them stands first on the next page.
 */
export function runOnNotes(pages: PageNoteItem[][], slices: PageSlice[]): PageNoteItem[][] {
  slices.forEach(({ noteOverPx }, i) => {
    if (!noteOverPx || !pages[i + 1]) return
    let room = pages[i].reduce((sum, note) => sum + note.height, 0) - noteOverPx
    const at = pages[i].findIndex((note) => (room -= note.height) < -0.5)
    if (at < 0) return
    const note = pages[i][at]
    const from = note.fromPx ?? 0
    const limit = from + note.height + room + 0.5
    const cut = note.lineEndsPx?.filter((end) => end > from + 0.5 && end <= limit).at(-1)
    const rest = pages[i].splice(at)
    if (cut) {
      pages[i].push({ ...note, fromPx: from, height: cut - from })
      rest[0] = { ...note, fromPx: cut, height: from + note.height - cut }
    }
    pages[i + 1].unshift(...rest)
  })
  return pages
}

/** Block-axis size of a vertical-text block's own box: its measured room less the space around it. */
export const verticalExtentPx = (b: BlockBox): number =>
  b.height - (b.leadFoldPx ?? 0) - (b.spaceAfterPx ?? 0) - (b.footnoteExtraPx ?? 0)

/**
 * Per-block placement for pages of vertical-text sections. Each block is
 * a writing-mode box as tall as the line length (contentWidth), measured by its
 * width (linesDown), paginated against the sideways fill extent (contentHeight) and
 * translated to its sideways slot. The box's flow footprint is trimmed to its
 * measured room via margin-bottom, also where the block runs over a page end, so
 * every block below stands where it was measured.
 * Only the canvas gives back a page's fill beyond its body height (trimPx).
 */
export function verticalTextSpecs(
  blocks: BlockBox[],
  slices: PageSlice[],
  sections: SectionInfo[],
  geoms: SectionGeom[],
  floats: FloatBox[] = [],
): ColumnBlockPlacement[] {
  const specs: ColumnBlockPlacement[] = []
  if (!sections.some((s) => sectionVertical(s.settings))) return specs
  const carriers = verticalFloatCarriers(floats, slices, geoms)
  for (const [el, { dy }] of carriers) specs.push({ el, dx: 0, dy })
  const flow = blocks.filter((b) => b.el && !b.floated)
  const at = new Map(flow.map((b, i) => [b, i]))
  const upright = (b: BlockBox | undefined) =>
    !!b && !!geoms[b.section ?? 0]?.vertical && !carriers.has(b.el!)
  let bi = 0
  for (const slice of slices) {
    const si = Math.max(0, Math.min(slice.section, sections.length - 1))
    const mode = sectionVertical(sections[si]?.settings)
    const g = geoms[Math.min(si, geoms.length - 1)]
    const bodyHeight = g?.contentWidth
    if (!mode || !g || bodyHeight === undefined) {
      while (bi < blocks.length && blocks[bi].top < slice.end - 0.5) bi++
      continue
    }
    const bands = slice.regions?.[0].columns
    const { colWidthPx: lineLen, gapPx } = sectionColGeom(sections[si], bodyHeight)
    const page: BlockBox[] = []
    while (bi < blocks.length && blocks[bi].top < slice.end - 0.5) {
      const b = blocks[bi++]
      if (b.el && !b.floated && !carriers.has(b.el) && b.top >= slice.start - 0.5) page.push(b)
    }
    const pageTrimPx = Math.max(0, slice.end - slice.start - bodyHeight)
    // a page inside one long paragraph: that paragraph's room gives back its fill too
    const running = page.length === 0 ? specs.at(-1)?.vertical : undefined
    if (running) running.trimPx = (running.trimPx ?? 0) + pageTrimPx
    let band = 0
    page.forEach((b, i) => {
      while (bands && band + 1 < bands.length && bands[band + 1].start <= b.top + 0.5) band++
      const off = b.top - (bands?.[band].start ?? slice.start)
      const shift = verticalBlockShift(mode, g.contentHeight, off, b)
      const [prev, next] = [flow[at.get(b)! - 1], flow[at.get(b)! + 1]]
      // the room below holds the space above the next block, whose own margin joins in
      const nextMarginPx =
        next && !upright(next) ? parseFloat(getComputedStyle(next.el!).marginTop) || 0 : 0
      const trimPx = i === page.length - 1 ? pageTrimPx : 0
      specs.push({
        el: b.el!,
        // extras captured during measurement: with the writing-mode decoration
        // applied, the physical margins no longer hold the indents
        widthPx: Math.max(0, lineLen - (b.inlineExtraPx ?? blockInlineExtraPx(b.el!))),
        dx: shift.dx,
        dy: band * (lineLen + gapPx) - (b.top - slice.start),
        vertical: {
          mode,
          ...(prev && !upright(prev) ? { lead: true } : {}),
          marginBottomPx:
            (next ? next.top - b.top : b.height - (b.footnoteExtraPx ?? 0)) -
            nextMarginPx -
            (b.el!.matches('table.doc-vert-block') ? b.fixedWidthPx! : lineLen),
          ...(trimPx > 0 ? { trimPx } : {}),
        },
      })
    })
  }
  return specs
}
