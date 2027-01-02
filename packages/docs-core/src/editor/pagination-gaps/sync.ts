// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { PageSlice, SectionGeom } from '../../pagination-types'
import type { SectionInfo } from '@gladoffice/docx-engine'
import { columnSeparatorStyles } from '../../pagination-sections'
import { autoLineMultOf } from '../../line-metrics'
import { insideFloatTable } from './gap-plugins'
import { pageFramesFromGaps } from './page-borders'

/** Per-page column-rule overlay, outside the editor's owned content DOM. */
export function syncColumnSeparators(
  wrap: HTMLElement,
  slices: PageSlice[],
  sections: SectionInfo[],
  geoms: SectionGeom[],
  zoomFactor: number,
): void {
  wrap.querySelector(':scope > .page-column-separators')?.remove()
  const layer = document.createElement('div')
  layer.className = 'page-column-separators'
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none'
  layer.setAttribute('aria-hidden', 'true')
  const first = sections[0] && { left: 0, width: sections[0].settings.pageWidth / 15 }
  const frames = pageFramesFromGaps(wrap, zoomFactor, first)
  slices.forEach((slice, i) => {
    const styles = columnSeparatorStyles(
      slice,
      sections,
      geoms[slice.section]?.topPx ?? 0,
      geoms[slice.section]?.contentWidth,
    )
    if (!styles.length) return
    const page = document.createElement('div')
    page.style.cssText = `position:absolute;left:${frames[i].left}px;top:${frames[i].top}px`
    for (const style of styles) {
      const rule = document.createElement('div')
      rule.className = 'doc-column-separator'
      rule.style.cssText = style
      page.appendChild(rule)
    }
    layer.appendChild(page)
  })
  if (layer.childElementCount) wrap.appendChild(layer)
}

/**
 * Differing-width documents: the shared .doc-page paper goes transparent and each
 * page paints its own sheet (paper color + shadow) at its centered position, so a
 * portrait page next to a landscape one keeps its real width. null clears the layer.
 */
export function syncPageSheets(
  wrap: HTMLElement,
  zoomFactor: number,
  first: { left: number; width: number } | null,
): void {
  let layer = wrap.querySelector(':scope > .page-sheets') as HTMLElement | null
  if (!first) {
    layer?.remove()
    return
  }
  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'page-sheets'
    wrap.appendChild(layer)
  }
  layer.textContent = ''
  for (const f of pageFramesFromGaps(wrap, zoomFactor, first)) {
    if (f.bottom - f.top <= 10) continue
    const el = document.createElement('div')
    el.className = 'page-sheet'
    el.style.top = `${f.top}px`
    el.style.height = `${f.bottom - f.top}px`
    el.style.left = `${f.left}px`
    el.style.width = `${f.width}px`
    layer.appendChild(el)
  }
}

/**
 * Phantom table rows (page-gap rows, repeated-header clones) occupy grid row
 * slots, so a vMerge cell spanning across them exhausts its rowspan early and
 * every later cell in the row shifts one column left. Bridge: grow each
 * crossing cell's rowspan by the phantom rows inside its span, keeping the
 * source value in data-base-rowspan (clone/export paths drop phantom rows and
 * restore from it). Idempotent; with no phantom rows left it restores all cells.
 */
export function syncPhantomRowspans(root: HTMLElement): void {
  // while the pagination measures, the phantom rows are hidden (styles.css
  // .measuring-natural) and take no grid row: every cell spans its own rows again
  const measuring = root.classList.contains('measuring-natural')
  const isPhantom = (tr: HTMLTableRowElement) =>
    !measuring && (tr.classList.contains('page-gap') || tr.classList.contains('page-repeat-header'))
  const grown = new Set<HTMLTableCellElement>()
  for (const table of Array.from(root.querySelectorAll('table'))) {
    const real: HTMLTableRowElement[] = []
    /** phantom rows between real[i-1] and real[i] */
    const phantomsBefore: number[] = []
    let pending = 0
    let hasPhantom = false
    for (const tr of Array.from(table.rows)) {
      if (isPhantom(tr)) {
        pending++
        hasPhantom = true
        continue
      }
      phantomsBefore.push(pending)
      pending = 0
      real.push(tr)
    }
    if (!hasPhantom) continue
    real.forEach((tr, start) => {
      for (const td of Array.from(tr.cells)) {
        const base = Number(td.getAttribute('data-base-rowspan')) || td.rowSpan
        if (base <= 1) continue
        // phantoms strictly inside the span [start, start+base): each boundary counts once
        let extra = 0
        for (let r = start + 1; r < Math.min(start + base, real.length); r++)
          extra += phantomsBefore[r]
        if (extra === 0) continue
        if (td.getAttribute('data-base-rowspan') !== String(base))
          td.setAttribute('data-base-rowspan', String(base))
        if (td.rowSpan !== base + extra) td.rowSpan = base + extra
        grown.add(td)
      }
    })
  }
  for (const td of Array.from(
    root.querySelectorAll<HTMLTableCellElement>('td[data-base-rowspan], th[data-base-rowspan]'),
  )) {
    if (grown.has(td)) continue
    td.rowSpan = Number(td.getAttribute('data-base-rowspan')) || 1
    td.removeAttribute('data-base-rowspan')
  }
}

export function sameGaps(a: DecorationSet, b: DecorationSet): boolean {
  const keyOf = (d: Decoration) => (d.spec as { key?: string }).key ?? ''
  const af = a.find()
  const bf = b.find()
  return (
    af.length === bf.length &&
    af.every((d, i) => d.from === bf[i].from && d.to === bf[i].to && keyOf(d) === keyOf(bf[i]))
  )
}

/**
 * Canvas display correction for floating boxes: a box is absolutely positioned
 * from its anchor's flow position, so page-gap bands inserted between the anchor
 * and the box's virtual Y are not reflected in its offset — the box would overlap
 * the gray gap / next page header area. Translate each box by the gap height
 * above its virtual position (idempotent; runs after setPageGaps).
 */
export function syncFloatShifts(
  pm: HTMLElement,
  floats: Array<{
    el: HTMLElement
    top: number
    anchorTop?: number
    pinned?: boolean
    pageRelV?: boolean
    pageRelFromPage?: boolean
  }>,
  origin: number,
  factor: number,
  firstPagePush = 0,
): void {
  if (floats.length === 0) return
  const gaps: Array<{ v: number; at: number; h: number; pull: number; push?: number }> = []
  let acc = 0
  // in-table gap rows / repeated-header clones displace the DOM below them just
  // like top-level gap widgets: a float anchored after a multi-page table would
  // otherwise resolve one page too high (its virtual top already excludes them)
  for (const el of Array.from(
    pm.querySelectorAll<HTMLElement>(
      '.page-gap, .page-float-host, .page-repeat-header:not(.page-gap *)',
    ),
  )) {
    // gap rows inside a floating table grow only the float's own box
    if (insideFloatTable(el)) continue
    const r = el.getBoundingClientRect()
    // true slice boundary when known: the widget can sit at the flow end
    // while its boundary lies inside trailing float-spill space, which would
    // otherwise pull every below-flow box of the same page onto the next one
    const b = parseFloat(el.dataset.boundaryY ?? '')
    const at = (r.top - origin - acc) / factor
    gaps.push({
      v: Number.isFinite(b) ? b : at,
      // where the widget sits: the next page's flow starts its height below it,
      // even when the boundary lies further down in trailing float-spill space
      at,
      h: r.height,
      // the stacked column space the gap takes back (PageGapSpec.pullUp)
      pull: parseFloat(el.dataset.pullUp ?? '') * factor || 0,
      // only page gaps know their page's header push; float hosts and repeated
      // header rows sit at the same virtual Y and must not clear it
      push: el.dataset.topPush === undefined ? undefined : parseFloat(el.dataset.topPush) || 0,
    })
    acc += r.height
  }
  // reads first: a style write between two getBoundingClientRect calls forces
  // a whole-document layout per float (thousands of anchored pictures hung
  // the renderer for minutes)
  const curTops = floats.map((f) => f.el.getBoundingClientRect().top)
  floats.forEach((f, i) => {
    let above = 0
    let pageStart = 0
    let pagePush = firstPagePush
    // page-absolute V boxes render on their ANCHOR's page at the page-relative
    // Y (Word): pinned tops already are page coords, pageRelV tops carry the
    // anchor position. Flow-positioned boxes keep their virtual Y.
    const abs = f.pinned || f.pageRelV
    const ref = abs ? (f.anchorTop ?? f.top) + 0.5 : f.top
    for (const g of gaps) {
      if (g.v <= ref) {
        above += abs ? g.h : g.h - g.pull
        if (abs && g.at >= pageStart) {
          pageStart = g.at
          if (g.push !== undefined) pagePush = g.push
        }
      }
    }
    // a box that hangs from the text goes where the page's alignment or a column takes its paragraph
    const carrier = abs ? null : f.el.closest<HTMLElement>('.doc-col-block')
    above += (parseFloat(carrier?.style.getPropertyValue('--col-dy') ?? '') || 0) * factor
    // page-edge V offsets count from the pgMar top, not the header-pushed flow start
    const rel = f.pageRelV ? f.top - (f.anchorTop ?? 0) - (f.pageRelFromPage ? pagePush : 0) : f.top
    const desired = origin + (pageStart + rel) * factor + above
    const applied = parseFloat(f.el.dataset.pageFloatDy ?? '0') || 0
    const next = applied + (desired - curTops[i]) / factor
    if (Math.abs(next) < 0.5) {
      f.el.style.removeProperty('--page-float-dy')
      delete f.el.dataset.pageFloatDy
    } else if (Math.abs(next - applied) > 0.5 || !f.el.dataset.pageFloatDy) {
      f.el.style.setProperty('--page-float-dy', `${next.toFixed(1)}px`)
      f.el.dataset.pageFloatDy = String(next)
    }
  })
}

const SIDE_PICTURES = ['square', 'tight', 'through']
  .flatMap((wrap) => [`.img-wrap-${wrap}-left`, `.img-wrap-${wrap}-right`])
  .join()

/** Marks a document that has vertical text, page bands or pictures beside the text: only there may
 *  the sibling rules for them be tried (docs-document-runtime.md, Long documents). */
export function markRareBlocks(pm: HTMLElement, hasVertical: boolean): void {
  const wrap = pm.closest('.page-wrap')
  wrap?.toggleAttribute('data-vertical-text', hasVertical)
  wrap?.toggleAttribute('data-page-bands', !!pm.querySelector('.doc-protected-pageband'))
  wrap?.toggleAttribute('data-side-pictures', !!pm.querySelector(SIDE_PICTURES))
}

/**
 * Word resumes body text below the union of wrapTopAndBottom bands: consecutive
 * anchor paragraphs (photo walls) stack their own lines, not their bands, so a
 * later anchor's origin sits one line below the previous anchor — not below its
 * whole band. Collapse each non-last wrapper to its anchor line and extend the
 * run's last wrapper so following text still resumes below the band union.
 * Layout-affecting, so it runs before measurement; idempotent (inputs are the
 * static data-band values and the anchor-line heights).
 */
export function syncAnchorBands(pm: HTMLElement, factor: number, modernLayout = false): void {
  let run: HTMLElement[] = []
  // the inputs are static band data and anchor-line heights, so the writes
  // can wait until the walk has read everything (no layout per anchor run)
  const writes: Array<[HTMLElement, number]> = []
  const drops: Array<[HTMLElement, number]> = []
  const apply = (el: HTMLElement, minHeight: number): void => {
    writes.push([el, minHeight])
  }
  const lineOf = (el: HTMLElement): HTMLElement | null =>
    el.querySelector<HTMLElement>(':scope > .doc-anchor-strut, :scope > .doc-textbox-stray')
  // a previously applied drop pads the strut: not part of the line
  const lineHeightOf = (el: HTMLElement): number => {
    const strut = lineOf(el)
    if (!strut) return 0
    return strut.getBoundingClientRect().height / factor - (parseFloat(strut.style.paddingTop) || 0)
  }
  // Word lays a lone anchor paragraph's own line out against its own bands too:
  // a wrapTopAndBottom box cutting into the line pushes the line below the box
  // (probe: 1.5pt rules at 0..20pt of a 20.7pt line all drop it, at 25pt not).
  // Word 2013+ tests the box against the text box of the line (single spacing,
  // top-aligned), Word 2010 against the whole line. Runs keep their photo-wall
  // layout: a member's own drop is cleared.
  const ownDrop = (el: HTMLElement, line: number, inRun: boolean): number => {
    const strut = lineOf(el)
    if (!strut) return 0
    if (inRun || line <= 0 || el.dataset.bandBeside === '1' || el.dataset.bandKeep === '1') {
      drops.push([strut, 0])
      return 0
    }
    const lineTop = (strut.getBoundingClientRect().top - el.getBoundingClientRect().top) / factor
    const bands = bandsOf(el)
    const textH = modernLayout && bands.length ? line / autoLineMultOf(strut) : line
    let top = lineTop
    for (let guard = 0; guard < 64; guard++) {
      const hit = bands.filter(([a, b]) => a < top + textH && b > top)
      if (hit.length === 0) break
      top = Math.max(...hit.map(([, b]) => b))
    }
    const drop = Math.max(0, Math.round(top - lineTop))
    drops.push([strut, drop])
    return drop
  }
  const commit = (el: HTMLElement, minHeight: number): void => {
    const own = Math.round(parseFloat(el.dataset.band ?? '0') || 0)
    if (minHeight === own) {
      if (el.dataset.bandAdj === undefined) return
      delete el.dataset.bandAdj
      el.style.minHeight = own > 0 ? `${own}px` : ''
      return
    }
    if (el.dataset.bandAdj === String(minHeight)) return
    el.dataset.bandAdj = String(minHeight)
    el.style.minHeight = minHeight > 0 ? `${minHeight}px` : ''
  }
  const bandsOf = (el: HTMLElement): Array<[number, number]> =>
    (el.dataset.bands ?? '')
      .split(' ')
      .map((s) => s.split(':').map(Number) as [number, number])
      .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
  // union of the accumulated band intervals (photos in one row overlap; their
  // coverage must not double-count)
  const mergedOf = (intervals: Array<[number, number]>): Array<[number, number]> => {
    const sorted = [...intervals].sort((a, b) => a[0] - b[0])
    const out: Array<[number, number]> = []
    for (const [a, b] of sorted) {
      const last = out[out.length - 1]
      if (last && a <= last[1]) last[1] = Math.max(last[1], b)
      else out.push([a, b])
    }
    return out
  }
  // a table-pushed band (data-band-beside) leaves side room: the empty
  // paragraphs between the anchor and the table lay their lines beside the
  // boxes in Word, so their heights come off the band instead of adding below
  let besideBand: HTMLElement | null = null
  let besideEmpties = 0
  const isEmptyParagraph = (el: HTMLElement): boolean =>
    el.tagName === 'P' && !(el.textContent ?? '').trim() && !el.querySelector('img, table')
  const settleBeside = (next: HTMLElement | null): void => {
    if (
      besideBand &&
      besideEmpties > 0 &&
      next &&
      (next.tagName === 'TABLE' || next.querySelector('table'))
    ) {
      const own = Math.round(parseFloat(besideBand.dataset.band ?? '0') || 0)
      const line = lineHeightOf(besideBand)
      apply(besideBand, Math.max(Math.round(line), Math.round(own - besideEmpties)))
    }
    besideBand = null
    besideEmpties = 0
  }
  const flush = (): void => {
    if (run.length > 1) {
      const intervals: Array<[number, number]> = []
      const tops: number[] = []
      let t = 0
      let bottom = 0
      // an anchor line that a band pushes down lands below every band it has
      // passed, never in a gap between two rows of an earlier wrapper (Word's
      // text position only moves down past a wrapTopAndBottom band). Side-room
      // bands (data-band-beside) are excluded: their paragraphs do lay out
      // next to the boxes.
      let floor = 0
      for (const el of run) {
        const line = lineHeightOf(el)
        // the anchor's own line stays put when earlier bands barely graze it
        // (Word excludes text lines from wrap bands; the half-line tolerance
        // absorbs our taller-than-Word line boxes) and otherwise drops below
        // every band passed so far
        const merged = mergedOf(intervals)
        let cand = t
        for (let guard = 0; guard < 64 && line > 0; guard++) {
          const hit = merged.filter(([a, b]) => a < cand + line && b > cand)
          const covered = hit.reduce(
            (s, [a, b]) => s + Math.min(b, cand + line) - Math.max(a, cand),
            0,
          )
          if (covered <= line / 2) break
          cand = Math.max(floor, Math.min(...hit.map(([, b]) => b)))
        }
        tops.push(cand)
        const beside = el.dataset.bandBeside === '1'
        for (const [a, b] of bandsOf(el)) {
          intervals.push([cand + a, cand + b])
          bottom = Math.max(bottom, cand + b)
          if (!beside) floor = Math.max(floor, cand + b)
        }
        ownDrop(el, line, true)
        t = cand + line
        bottom = Math.max(bottom, t)
      }
      run.forEach((el, i) => {
        const h = i === run.length - 1 ? bottom - tops[i] : tops[i + 1] - tops[i]
        apply(el, Math.max(0, Math.round(h)))
      })
    } else if (run.length === 1) {
      apply(run[0], Math.round(parseFloat(run[0].dataset.band ?? '0') || 0))
      ownDrop(run[0], lineHeightOf(run[0]), false)
    }
    const last = run[run.length - 1]
    if (last?.dataset.bandBeside === '1') besideBand = last
    run = []
  }
  for (const el of Array.from(pm.children) as HTMLElement[]) {
    if (
      el.classList.contains('page-gap') ||
      el.classList.contains('page-float-host') ||
      el.classList.contains('page-float-carry') ||
      el.classList.contains('page-repeat-header')
    ) {
      continue
    }
    if (
      el.classList.contains('doc-protected-floating') &&
      !el.classList.contains('doc-protected-pagepinned')
    ) {
      settleBeside(null)
      run.push(el)
      continue
    }
    flush()
    if (besideBand && isEmptyParagraph(el)) {
      const cs = getComputedStyle(el)
      besideEmpties +=
        el.getBoundingClientRect().height / factor +
        (parseFloat(cs.marginTop) || 0) +
        (parseFloat(cs.marginBottom) || 0)
      continue
    }
    settleBeside(el)
  }
  flush()
  settleBeside(null)
  for (const [el, minHeight] of writes) commit(el, minHeight)
  for (const [strut, drop] of drops) {
    const next = drop > 0 ? `${drop}px` : ''
    if (strut.style.paddingTop !== next) strut.style.paddingTop = next
  }
}

/**
 * Word keeps anchored objects on the page: a cell-anchored box whose negative
 * offset lifts it above the paper top (0219: a glossary title box -82pt above
 * a first-row cell paragraph rendered clipped off the paper) is pushed back
 * down to the paper edge. Cell boxes are overlay-only (zero flow footprint),
 * so the shift has no layout feedback. Idempotent via the same
 * --page-float-dy channel as syncFloatShifts.
 */
export function clampCellBoxTops(pm: HTMLElement, paperTop: number, factor: number): void {
  const boxes = Array.from(
    pm.querySelectorAll<HTMLElement>('.doc-cell-boxes > .doc-textbox, .doc-cell-boxes > div'),
  )
  const rects = boxes.map((box) => box.getBoundingClientRect())
  boxes.forEach((box, i) => {
    const r = rects[i]
    if (r.height <= 0) return
    const applied = parseFloat(box.dataset.pageFloatDy ?? '0') || 0
    const naturalTop = r.top - applied * factor
    const next = Math.max(0, (paperTop - naturalTop) / factor)
    if (next < 0.5) {
      if (box.dataset.pageFloatDy) {
        box.style.removeProperty('--page-float-dy')
        delete box.dataset.pageFloatDy
      }
    } else if (Math.abs(next - applied) > 0.5 || !box.dataset.pageFloatDy) {
      box.style.setProperty('--page-float-dy', `${next.toFixed(1)}px`)
      box.dataset.pageFloatDy = String(next)
    }
  })
}

/** Word confines a layoutInCell picture to its cell: a negative anchor offset
 *  lifting it past the cell top is pushed back down (--cell-lift margin term). */
export function clampCellImageTops(pm: HTMLElement, factor: number): void {
  const imgs = Array.from(pm.querySelectorAll<HTMLElement>('td img[data-cell-lift]'))
  const rects = imgs.map((img) => {
    const cell = img.closest('td')
    if (!cell) return null
    const cs = getComputedStyle(cell)
    const inset = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0)
    return {
      top: img.getBoundingClientRect().top,
      cellTop: cell.getBoundingClientRect().top + inset * factor,
    }
  })
  imgs.forEach((img, i) => {
    const r = rects[i]
    if (!r) return
    const applied = parseFloat(img.dataset.cellLiftDy ?? '') || 0
    const next = Math.max(0, (r.cellTop - (r.top - applied * factor)) / factor)
    if (next < 0.5) {
      if (applied) {
        img.style.removeProperty('--cell-lift')
        delete img.dataset.cellLiftDy
      }
    } else if (Math.abs(next - applied) > 0.5) {
      img.style.setProperty('--cell-lift', `${next.toFixed(1)}px`)
      img.dataset.cellLiftDy = String(next)
    }
  })
}

/**
 * In-table page gaps paint their bands inside the spanning cell's
 * .page-gap-table-fill, whose containing block is the cell — origin at the
 * table's left edge, width the table's. An indented, margin-spilling, or
 * narrower-than-paper table therefore shifted the whole footer + gray band +
 * header strip off the paper (public issue #174: a full-width w:tblInd table
 * pushed the band 32px right of the page). Re-anchor each fill to the paper
 * box by measurement (idempotent — the absolute fill has no layout feedback;
 * runs after setPageGaps/setColumnLayout while the widgets' rects are final).
 * Strips and floating images inside the fill then live in paper coordinates,
 * same as block/inline gap boxes.
 */
export function alignTableGapFills(pm: HTMLElement, factor: number): void {
  const fills = pm.querySelectorAll<HTMLElement>('.page-gap-table-fill')
  if (fills.length === 0) return
  // 0.1px-rounded without forced decimals: serialized style values round-trip
  // ('-32.0px' would read back as '-32px' and defeat the dirty checks)
  const px = (v: number) => `${Math.round(v * 10) / 10}px`
  const pmRect = pm.getBoundingClientRect()
  // measure every cell before the first style write (one layout, not one per fill)
  const cellLefts = Array.from(fills, (fill) => fill.parentElement?.getBoundingClientRect().left)
  Array.from(fills).forEach((fill, i) => {
    const cellLeft = cellLefts[i]
    if (cellLeft === undefined) return
    // differing-width documents: the fill covers the table's own page, not the paper
    const gap = fill.closest<HTMLElement>('.page-gap')
    const pageX = parseFloat(gap?.style.getPropertyValue('--gap-page-x') ?? '')
    const pageW = parseFloat(gap?.style.getPropertyValue('--gap-page-w') ?? '')
    const onPage = Number.isFinite(pageX) && Number.isFinite(pageW)
    const left = px((pmRect.left - cellLeft) / factor + (onPage ? pageX : 0))
    const width = px(onPage ? pageW : pmRect.width / factor)
    if (fill.style.left !== left) fill.style.left = left
    if (fill.style.width !== width) fill.style.width = width
    // inset:0 from the stylesheet would over-constrain against the explicit width
    if (fill.style.right !== 'auto') fill.style.right = 'auto'
  })
}

/**
 * Differing-width documents: gap header/footer strips live inside gap boxes whose
 * origin shifts with the next section's margins (and, for in-table gaps, with the
 * spanning cell's grid position), so no static left fits every gap kind. Align
 * each strip to the body blocks' left edge by measurement (idempotent; runs after
 * setPageGaps while the widgets' rects are final).
 */
export function alignGapHfStrips(pm: HTMLElement, bodyLeftPx: number, factor: number): void {
  const pmLeft = pm.getBoundingClientRect().left
  const canvasTarget = pmLeft + bodyLeftPx * factor
  const strips = Array.from(pm.querySelectorAll<HTMLElement>('.page-gap-hf'))
  // widget DOM reused from an equal-width era still carries the stylesheet
  // centering (left:50% + translateX(-50%)): pin every strip before measuring,
  // or the increment is applied against the wrong base. Pins, then one round
  // of measurement, then the shifts: a write between two measurements forces
  // a whole-document layout per strip
  for (const el of strips) {
    if (el.style.transform !== 'none') el.style.transform = 'none'
    if (!el.style.left) el.style.left = '0px'
  }
  const stripLefts = strips.map((el) => el.getBoundingClientRect().left)
  strips.forEach((el, i) => {
    // prefer the strip's own section inset (--hf-ml: the footer above a section
    // break belongs to the PREVIOUS section, the header below it to the next one),
    // then the gap's next-section inset (--gap-ml, makeGapEl): mixed-margin
    // documents must not pin every strip to the first section's column; strips
    // with neither (legacy widget DOM) keep the canvas target
    const own =
      el.style.getPropertyValue('--hf-ml') ||
      el.closest<HTMLElement>('.page-gap')?.style.getPropertyValue('--gap-ml')
    const ownPx = own ? parseFloat(own) : NaN
    const target = Number.isFinite(ownPx) ? pmLeft + ownPx * factor : canvasTarget
    const delta = (target - stripLefts[i]) / factor
    if (Math.abs(delta) < 0.5) return
    el.style.left = `${((parseFloat(el.style.left) || 0) + delta).toFixed(1)}px`
  })
  // floating header images and footnote areas carry their paper x; an image's own
  // rect includes the anchor translate, so re-anchor from the positioned host's origin
  const anchored = Array.from(pm.querySelectorAll<HTMLElement>('.page-gap [data-paper-x]'))
  const hostLefts = anchored.map((el) => el.offsetParent?.getBoundingClientRect().left)
  anchored.forEach((el, i) => {
    const hostLeft = hostLefts[i]
    if (hostLeft === undefined) return
    const left = (parseFloat(el.dataset.paperX!) - (hostLeft - pmLeft) / factor).toFixed(1)
    if (el.style.left !== `${left}px`) el.style.left = `${left}px`
  })
}

/** remove all float display shifts (leaving print view) */
export function clearFloatShifts(pm: HTMLElement): void {
  for (const el of Array.from(pm.querySelectorAll<HTMLElement>('[data-page-float-dy]'))) {
    el.style.removeProperty('--page-float-dy')
    delete el.dataset.pageFloatDy
  }
}
