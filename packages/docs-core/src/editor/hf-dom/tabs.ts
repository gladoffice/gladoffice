// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { HfCellParaProps, HfParagraph, HfTableRow, Run } from '@gladoffice/docx-engine'
import { cssLineHeight, cssRunFontFamily } from '../../line-metrics'
import { ptabLeader } from '../decoration-extensions/tab-stops'
import type { HfCellGeometry } from './cell-style'
import type { HfStripGeom } from './floats'

/** one tab-delimited chunk of a paragraph: the runs after the k-th tab, laid out at its stop */
export interface HfTabSegment {
  runs: Run[]
  /** offset from the text-column left edge; pct = margin-relative (w:ptab / implicit stops) */
  left: { px: number } | { pct: number }
  anchor: 'left' | 'center' | 'right'
  leader?: { kind: string; from: string; to: string }
  /** laid-out right edge of a px-placed segment (column px) */
  endPx?: number
}

export interface HfTabLayout {
  lead: Run[]
  segments: HfTabSegment[]
  minHeightPt?: number
  /** w:jc of the tab-laid line: Word lays tabs out in left-aligned space, then
   *  shifts the whole line (right: line end at the column edge; center: line
   *  centered). lineEndPx = laid-out line end in column space. */
  shift?: { align: 'center' | 'right'; lineEndPx: number }
  /** runs a cell-edge tab pushed onto the next line (Word 2013+ wrap) */
  rest?: Run[]
}

/** tab layout inside a table cell: stops measure from the cell text edge,
 *  the lead text starts at the paragraph indent, tabs reaching widthPx overflow */
export interface HfCellTabOpts {
  startPx: number
  widthPx?: number
  overflow?: HfTableRow['tabOverflow']
}

export const TWIPS_PER_PX = 15
/** default tab grid past the last explicit stop (720 twips, matches Word) */
const HF_DEFAULT_GRID_PX = 48
const HF_DEFAULT_FONT_PT = 10.5

/** effective strip base size (pt): the mounted --hf-default-fs (docStyleCss,
 *  shrink-only) when present, so tab measures match what the strip paints */
function hfBaseFontPt(): number {
  if (typeof document === 'undefined') return HF_DEFAULT_FONT_PT
  const host = document.querySelector('.page-wrap, .doc-page, .pv-page')
  if (!host) return HF_DEFAULT_FONT_PT
  const pt = parseFloat(getComputedStyle(host).getPropertyValue('--hf-default-fs'))
  return Number.isFinite(pt) && pt > 0 ? pt : HF_DEFAULT_FONT_PT
}

let hfMeasureCtx: CanvasRenderingContext2D | null | undefined
/** approximate rendered width of hf runs (px): canvas mirror of applyRunStyle's font mapping.
 *  `display` is the caller's field substitution (PAGE_MARK -> the page digits): the raw
 *  private-use marks measure as notdef boxes and would skew stop placement. */
function hfRunsWidthPx(runs: Run[], display: (text: string) => string): number {
  if (hfMeasureCtx === undefined) {
    hfMeasureCtx =
      typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
  }
  let w = 0
  const basePt = hfBaseFontPt()
  for (const run of runs) {
    if (run.image?.widthPx) w += run.image.widthPx
    if (!run.text) continue
    const shown = display(run.text)
    const text = run.caps === 'all' ? shown.toUpperCase() : shown
    const sizePt = run.sizeHalfPoints ? run.sizeHalfPoints / 2 : basePt
    if (hfMeasureCtx) {
      const family =
        run.font || run.fontAscii ? cssRunFontFamily(run.fontAscii, run.font) : 'sans-serif'
      // Detached-canvas font parsing cannot resolve var() (no element style context —
      // the whole assignment would be ignored): inline each var's fallback chain
      const canvasFamily = family.replace(/var\(--[\w-]+,([^)]*)\)/g, '$1')
      hfMeasureCtx.font = `${run.italic ? 'italic ' : ''}${run.bold ? '600 ' : ''}${(sizePt * 4) / 3}px ${canvasFamily}`
      w += hfMeasureCtx.measureText(text).width
    } else {
      w += text.length * sizePt * 0.5 * (4 / 3)
    }
    if (run.charSpacingTwips) w += (((run.charSpacingTwips / 20) * 4) / 3) * text.length
  }
  return w
}

/**
 * Tab layout of a header/footer paragraph, Word semantics: style-chain and
 * direct stops are pre-merged by the parser; each tab advances from the
 * current position to the next stop past it (center/right stops align their
 * segment at the stop), the default grid takes over past the last stop, and
 * w:jc then shifts the whole laid-out line. Returns null when the paragraph
 * has no tab. Without any stops the implicit header stops apply (center at
 * half the column, then its right edge).
 */
export function hfTabSegments(
  para: Pick<HfParagraph, 'runs' | 'tabStops' | 'ptabAligns' | 'align'>,
  display: (text: string) => string = (t) => t,
  cell?: HfCellTabOpts,
): HfTabLayout | null {
  if (!para.runs.some((r) => r.text.includes('\t'))) return null
  const chunks: Run[][] = [[]]
  for (const run of para.runs) {
    const pieces = run.text.split('\t')
    chunks[chunks.length - 1].push({ ...run, text: pieces[0] })
    for (const piece of pieces.slice(1)) chunks.push([{ ...run, text: piece }])
  }
  const stops = (para.tabStops ?? [])
    .filter(
      (s) =>
        (s.val === 'left' || s.val === 'center' || s.val === 'right' || s.val === 'decimal') &&
        Number.isFinite(s.pos),
    )
    .map((s) => ({ ...s, x: s.pos / TWIPS_PER_PX }))
    .sort((a, b) => a.x - b.x)

  const segments: HfTabSegment[] = []
  let usedPct = false
  let rest: Run[] | undefined
  let x = (cell?.startPx ?? 0) + hfRunsWidthPx(chunks[0], display)
  let end = `${x}px`
  for (let k = 1; k < chunks.length; k++) {
    const runs = chunks[k].filter((r) => r.text !== '' || r.image)
    const segW = hfRunsWidthPx(runs, display)
    // w:ptab carries its own margin-relative alignment and ignores tab stops
    const ptab = para.ptabAligns?.[k - 1]
    if (ptab || (stops.length === 0 && !cell)) {
      // implicit Word header/footer stops: first tab to the column center, next to its right edge
      usedPct = true
      const anchor = ptab ?? (k === 1 ? 'center' : 'right')
      const pct = anchor === 'center' ? 50 : anchor === 'right' ? 100 : 0
      const offset = (segW * pct) / 100
      const kind = ptabLeader(chunks[k][0].ptab)
      const seg: HfTabSegment = { runs, left: { pct }, anchor }
      if (kind) seg.leader = { kind, from: end, to: `calc(${pct}% - ${offset}px)` }
      segments.push(seg)
      end = `calc(${pct}% + ${segW - offset}px)`
      continue
    }
    const stop = stops.find((s) => s.x > x + 0.5)
    const target = stop
      ? stop.x
      : (Math.floor((x + 0.5) / HF_DEFAULT_GRID_PX) + 1) * HF_DEFAULT_GRID_PX
    // a tab reaching the cell edge: Word 2013+ wraps what follows onto the next
    // line (starting at the indent); legacy layout leaves it beyond the edge,
    // where the cell clips it
    if (cell?.widthPx != null && cell.overflow === 'wrap' && target >= cell.widthPx - 0.5) {
      if (runs.length > 0 || k + 1 < chunks.length) {
        rest = chunks
          .slice(k)
          .flatMap((c, i) =>
            i === 0 ? c : c.map((r, j) => (j === 0 ? { ...r, text: `\t${r.text}` } : r)),
          )
        const first = rest.findIndex((r) => r.text !== '')
        if (first >= 0) rest[first] = { ...rest[first], text: rest[first].text.replace(/^\s+/, '') }
        rest = rest.filter((r) => r.text !== '' || r.image)
      }
      break
    }
    const val = stop?.val ?? 'left'
    const placed = Math.max(
      x,
      val === 'center' ? target - segW / 2 : val === 'left' ? target : target - segW,
    )
    // only an explicit stop may carry text past the column (a default-grid tab wraps in Word)
    const kind = stop?.leader
    if (runs.length > 0 || kind) {
      segments.push({
        runs,
        left: { px: placed },
        anchor: 'left',
        ...(kind ? { leader: { kind, from: end, to: `${placed}px` } } : {}),
        ...(stop ? { endPx: placed + segW } : {}),
      })
    }
    x = placed + segW
    end = `${x}px`
  }
  // absolutely positioned segments add no flow height: an oversized run after a
  // tab (or an empty lead) would collapse to the strip's min-height and clip
  const maxHalfPoints = Math.max(0, ...para.runs.map((r) => r.sizeHalfPoints ?? 0))
  const align = para.align
  return {
    lead: chunks[0].filter((r) => r.text !== '' || r.image),
    segments,
    ...(maxHalfPoints > 0 ? { minHeightPt: (maxHalfPoints / 2) * 1.3 } : {}),
    ...(!usedPct && !cell && (align === 'center' || align === 'right')
      ? { shift: { align, lineEndPx: x } }
      : {}),
    ...(rest?.length ? { rest } : {}),
  }
}

/** Tab layouts of a strip paragraph, one per w:br line: every line lays its
 *  tabs out from the column edge again, w:ptab alignments keep their overall
 *  order across lines. Null when the paragraph has no tab. */
export function hfTabLines(
  para: Pick<HfParagraph, 'runs' | 'tabStops' | 'ptabAligns' | 'align'>,
  display: (text: string) => string = (t) => t,
): HfTabLayout[] | null {
  if (!para.runs.some((r) => r.text.includes('\t'))) return null
  if (!para.runs.some((r) => r.text.includes('\n'))) return [hfTabSegments(para, display)!]
  const lines: Run[][] = [[]]
  for (const run of para.runs) {
    const pieces = run.text.split('\n')
    lines[lines.length - 1].push({ ...run, text: pieces[0] })
    for (const piece of pieces.slice(1)) lines.push([{ ...run, text: piece }])
  }
  let tabsBefore = 0
  return lines.map((runs) => {
    const line = { ...para, runs, ptabAligns: para.ptabAligns?.slice(tabsBefore) }
    tabsBefore += runs.reduce((n, r) => n + r.text.split('\t').length - 1, 0)
    return (
      hfTabSegments(line, display) ?? {
        lead: runs.filter((r) => r.text !== '' || r.image),
        segments: [],
      }
    )
  })
}

/** tallest picture inside the line's positioned segments (px): out of flow, so the line needs an
 *  in-flow strut of that height */
export function hfTabSegImageHeightPx(layout: HfTabLayout): number {
  return Math.max(
    0,
    ...layout.segments.flatMap((s) =>
      s.runs.map((r) => (r.image?.rule ? 0 : (r.image?.heightPx ?? 0))),
    ),
  )
}

/** How far (px) tab segments run past the text column: Word keeps a stop set
 *  beyond the right margin and lets its text reach into the margin (a footer's
 *  right stop at 9360 twips on a 9070-twip column), so the strip's clip box
 *  widens by that much, never past the paper edge */
export function hfTabOverflowPx(lines: HfTabLayout[], geom: HfStripGeom | undefined): number {
  if (!geom) return 0
  const column = geom.pageW - geom.marginLeft - geom.marginRight
  let end = 0
  for (const line of lines) for (const seg of line.segments) end = Math.max(end, seg.endPx ?? 0)
  return Math.min(Math.max(0, end - column), Math.max(0, geom.marginRight))
}

/** a tab line whose lead shows nothing (footer starting with a tab) has no
 *  in-flow line box: without a strut the line collapses to zero height and
 *  the strip's overflow clips the positioned segments */
export function hfTabLeadNeedsStrut(layout: HfTabLayout): boolean {
  return !layout.lead.some((r) => r.text.trim() || r.image)
}

/** Tab layout of one cell paragraph as display lines (null without tabs).
 *  Stops measure from the cell text edge; an overflowing tab wraps the rest
 *  onto further lines under Word 2013+ layout. */
export function hfCellTabLines(
  runs: Run[],
  props: HfCellParaProps | undefined,
  geom: HfCellGeometry,
  row: HfTableRow | undefined,
  display: (text: string) => string = (t) => t,
): HfTabLayout[] | null {
  if (!runs.some((r) => r.text.includes('\t'))) return null
  const opts: HfCellTabOpts = {
    startPx: Math.max(0, (props?.indentLeft ?? 0) + (props?.indentFirstLine ?? 0)) / TWIPS_PER_PX,
    ...(geom.textWidthPx != null ? { widthPx: geom.textWidthPx } : {}),
    ...(row?.tabOverflow ? { overflow: row.tabOverflow } : {}),
  }
  const lines: HfTabLayout[] = []
  let current: Run[] | undefined = runs
  while (current) {
    const line = hfTabSegments({ runs: current, tabStops: props?.tabStops }, display, opts)
    if (!line) {
      lines.push({ lead: current, segments: [] })
      break
    }
    // a segment starting past the cell edge is invisible; its box must not
    // exist either (Chromium's print fit-to-paper measures clipped boxes and
    // would shrink the whole export)
    if (opts.widthPx != null) {
      const w = opts.widthPx
      line.segments = line.segments.filter((s) => !('px' in s.left) || s.left.px < w - 0.5)
    }
    lines.push(line)
    current = line.rest
  }
  return lines
}

/** cell segment placement: the box ends at the cell text edge (see hfCellTabLines) */
export function hfCellSegStyle(seg: HfTabSegment): Record<string, string> {
  const left = 'px' in seg.left ? seg.left.px : 0
  return { left: `${left.toFixed(1)}px`, maxWidth: `calc(100% - ${left.toFixed(1)}px)` }
}

/** CSS left of a tab segment, including the line's w:jc shift (never left of its laid-out spot) */
export function hfSegLeftCss(seg: HfTabSegment, layout: HfTabLayout): string {
  if ('pct' in seg.left) return `${seg.left.pct}%`
  const px = seg.left.px
  const s = layout.shift
  if (!s) return `${px.toFixed(1)}px`
  return s.align === 'right'
    ? `max(${px.toFixed(1)}px, calc(100% - ${(s.lineEndPx - px).toFixed(1)}px))`
    : `max(${px.toFixed(1)}px, calc(50% + ${(px - s.lineEndPx / 2).toFixed(1)}px))`
}

/** text-indent that applies the line's w:jc shift to the in-flow lead runs */
export function hfLeadIndentCss(layout: HfTabLayout): string | null {
  const s = layout.shift
  if (!s) return null
  return s.align === 'right'
    ? `max(0px, calc(100% - ${s.lineEndPx.toFixed(1)}px))`
    : `max(0px, calc(50% - ${(s.lineEndPx / 2).toFixed(1)}px))`
}

/**
 * Largest declared run size (pt) when every text-bearing run of the strip
 * declares one, else null (some run inherits the strip base). Whitespace-only
 * runs don't size lines in Word and only count when nothing else does (an
 * empty paragraph is sized by its mark).
 */
/** strip paragraph line-height from its (style-resolved) w:spacing; strips sit
 *  outside the body grid, so multiples stay plain unitless factors */
export function hfParaLineHeightCss(para: {
  lineRule?: 'auto' | 'atLeast' | 'exact'
  lineRawTwips?: number
  lineSpacing?: number
}): string | null {
  if (para.lineRule === 'exact' || para.lineRule === 'atLeast') {
    return cssLineHeight(para.lineRule, para.lineRawTwips, para.lineSpacing)
  }
  const m =
    para.lineSpacing ??
    (para.lineRule === 'auto' && para.lineRawTwips ? para.lineRawTwips / 240 : undefined)
  return m ? `calc(var(--doc-line-factor,1.2) * ${m})` : null
}

export function hfDeclaredStrutPt(paras: HfParagraph[]): number | null {
  let text: number | null = null
  let blank: number | null = null
  const scan = (runs: Run[]): boolean => {
    for (const run of runs) {
      if (!run.text && run.image) continue
      const sz = run.sizeHalfPoints
      if (!(run.text ?? '').trim()) {
        if (sz) blank = Math.max(blank ?? 0, sz)
        continue
      }
      if (!sz) return false
      text = Math.max(text ?? 0, sz)
    }
    return true
  }
  for (const p of paras) {
    if (p.boxAnchored) continue
    if (p.cells) {
      for (const c of p.cells) for (const runs of c.paras) if (!scan(runs)) return null
    } else if (!scan(p.runs)) return null
  }
  const half = text ?? blank
  return half ? half / 2 : null
}
