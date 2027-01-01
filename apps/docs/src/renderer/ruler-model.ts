// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import type { SectionSettings, TabStop } from '@gladoffice/docx-engine'
import type { MeasurementUnit } from './units'

/** Largest page width the ruler will lay out: ticks, zones and default-stop
 *  guides all derive from it, so a corrupt/huge section cannot OOM the tab. */
export const MAX_RULER_INCHES = 50
const MAX_RULER_TWIPS = MAX_RULER_INCHES * 1440
/** Keyboard nudge step (Word snap grid) and Shift-nudge step. */
const RULER_SNAP_TWIPS = 60
/** Word snaps indent and margin markers to 1/16 in (Option disables it). */
export const INDENT_SNAP_TWIPS = 90
/** Word refuses a margin drag that leaves less than half an inch of body. */
const MIN_BODY_TWIPS = 720

interface RulerDims {
  /** finite page width in twips actually laid out */
  pageWidth: number
  marginLeft: number
  marginRight: number
  /** whole inches ticked, capped */
  inches: number
}

/** Section geometry arrives from the file: coerce to finite, in-range dims. */
export function rulerDims(section: SectionSettings): RulerDims {
  const finite = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback
  const pageWidth = Math.min(finite(section.pageWidth, 12240), MAX_RULER_TWIPS)
  const marginLeft = Math.min(finite(section.marginLeft, 1440), pageWidth)
  const marginRight = Math.min(finite(section.marginRight, 1440), pageWidth)
  const inches = Math.floor(pageWidth / 1440)
  return { pageWidth, marginLeft, marginRight, inches }
}

/** Ruler graduation per unit (twips): numbered majors, a taller mid tick and
 *  minor ticks; `perMajor` is the printed count per major (36 pt, 10 mm, 6 pi). */
const RULER_SCALES: Record<
  MeasurementUnit,
  { major: number; mid: number; minor: number; perMajor: number }
> = {
  in: { major: 1440, mid: 720, minor: 180, perMajor: 1 },
  cm: { major: 1440 / 2.54, mid: 720 / 2.54, minor: 360 / 2.54, perMajor: 1 },
  mm: { major: 1440 / 2.54, mid: 720 / 2.54, minor: 360 / 2.54, perMajor: 10 },
  pt: { major: 720, mid: 360, minor: 180, perMajor: 36 },
  pi: { major: 1440, mid: 720, minor: 240, perMajor: 6 },
}

interface RulerTick {
  /** twips from the page's left edge */
  pos: number
  kind: 'num' | 'mid' | 'minor'
  label?: string
}

/** Word numbers the ruler from the text origin (left margin, or the cell's
 *  left edge) outward on both sides; the origin itself carries no number. */
export function rulerTicks(pageWidth: number, origin: number, unit: MeasurementUnit): RulerTick[] {
  const sc = RULER_SCALES[unit]
  const perMajor = Math.round(sc.major / sc.minor)
  const perMid = Math.round(sc.mid / sc.minor)
  const out: RulerTick[] = []
  const push = (k: number, pos: number) => {
    if (k % perMajor === 0)
      out.push({ pos, kind: 'num', label: String((k / perMajor) * sc.perMajor) })
    else out.push({ pos, kind: k % perMid === 0 ? 'mid' : 'minor' })
  }
  for (let k = 1; origin + k * sc.minor <= pageWidth + 0.5; k++) push(k, origin + k * sc.minor)
  for (let k = 1; origin - k * sc.minor >= -0.5; k++) push(k, origin - k * sc.minor)
  return out
}

/** Word tab-stop snap grid: nearest 60 twips (~0.04in). */
export function snapTabTwips(posTwips: number): number {
  if (!Number.isFinite(posTwips)) return 0
  return Math.round(posTwips / RULER_SNAP_TWIPS) * RULER_SNAP_TWIPS
}

export function snapIndentTwips(posTwips: number, snap = true): number {
  if (!Number.isFinite(posTwips)) return 0
  return snap ? Math.round(posTwips / INDENT_SNAP_TWIPS) * INDENT_SNAP_TWIPS : Math.round(posTwips)
}

/** A `clear` stop cancels an inherited stop — it marks no position, so the
    ruler renders nothing for it (write-back still carries it). Exported for tests. */
export function isRenderableTabStop(stop: TabStop): boolean {
  return stop.val !== 'clear'
}

/** shared with the agent's setTabStops (docs-core editor/tab-stop-list.ts) */
export { directTabStops } from '@gladoffice/docs-core/editor/tab-stop-list'

/**
 * Stable identity per stop, carried across renders. The stop list is re-parsed
 * from the paragraph attributes on every render, so neither the array nor its
 * objects survive, and a marker's position in the list is not an identity
 * either: a nudge that re-sorts `stops` moves it to another index. Stops that
 * kept their position keep their id; the rest are aligned to the still
 * unclaimed ids, so a stop that crossed a neighbour follows its own marker
 * instead of the index it used to sit at. A stop with no id left to inherit is
 * given a minted one rather than one derived from its index: a deleted stop
 * takes its index out of the list, so the next added stop would land on the
 * key a live marker still holds. Exported for tests.
 */
export function stableStopIds(prev: TabStop[], prevIds: string[], next: TabStop[]): string[] {
  const taken = new Set<number>()
  // every id handed out below, so no two stops in one list can share a key
  const used = new Set<string>()
  const out: string[] = new Array(next.length)
  const claim = (index: number, want: (s: TabStop) => boolean): void => {
    for (let i = 0; i < prev.length; i++) {
      const id = prevIds[i]
      if (taken.has(i) || id === undefined || used.has(id)) continue
      if (want(prev[i]!)) {
        taken.add(i)
        used.add(id)
        out[index] = id
        return
      }
    }
  }
  // a stop that did not move keeps its marker
  next.forEach((stop, i) => claim(i, (p) => p.pos === stop.pos && p.val === stop.val))
  // Moving an inherited stop inserts a clear at its old position. Give the
  // visible stop its previous identity before a newly inserted clear can claim it.
  next.forEach((stop, i) => {
    if (out[i] === undefined) claim(i, (previous) => previous.val === stop.val)
  })
  // the moved ones take the ids of the stops they passed, in order
  let cursor = 0
  next.forEach((stop, i) => {
    if (out[i] !== undefined) return
    while (cursor < prev.length && taken.has(cursor)) cursor++
    const inherited = prevIds[cursor]
    if (cursor < prev.length && inherited !== undefined && !used.has(inherited)) {
      taken.add(cursor)
      used.add(inherited)
      out[i] = inherited
      cursor++
      return
    }
    // nothing left to inherit: mint the first id no marker is holding, and one
    // the previous list was not using either, so a re-added stop stays distinct
    let n = 0
    while (used.has(`s${n}`) || prevIds.includes(`s${n}`)) n++
    const minted = `s${n}`
    out[i] = minted
    used.add(minted)
  })
  return out
}

/** Paragraph indents in twips, w:ind semantics: negative firstLine = hanging. */
export interface ParagraphIndents {
  left: number
  right: number
  firstLine: number
}

/** The column the indents are measured from: the page body, or the cell the caret is in. */
export interface BodyBounds {
  left: number
  right: number
  inCell: boolean
}

export type IndentMarker = 'firstLine' | 'hanging' | 'left' | 'right'

export interface IndentAttrs {
  indentLeft?: number
  indentRight?: number
  indentFirstLine?: number
}

/** Absolute marker positions (twips from the page's left edge). */
export function indentMarkerPositions(
  ind: ParagraphIndents,
  body: BodyBounds,
): Record<IndentMarker, number> {
  return {
    firstLine: body.left + ind.left + ind.firstLine,
    hanging: body.left + ind.left,
    left: body.left + ind.left,
    right: body.right - ind.right,
  }
}

/**
 * Word's marker semantics: first-line moves only the first line, hanging moves
 * the wrapped lines while the first line stays put, the box moves both, right
 * moves the right edge. `abs` is the snapped target position of the dragged
 * marker; markers never cross each other or leave the page.
 */
export function applyIndentDrag(
  marker: IndentMarker,
  ind: ParagraphIndents,
  abs: number,
  body: BodyBounds,
  pageWidth: number,
): { indents: ParagraphIndents; attrs: IndentAttrs } {
  const pos = indentMarkerPositions(ind, body)
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
  if (marker === 'right') {
    const right = clamp(abs, Math.max(pos.firstLine, pos.hanging) + INDENT_SNAP_TWIPS, pageWidth)
    const indentRight = body.right - right
    return { indents: { ...ind, right: indentRight }, attrs: { indentRight } }
  }
  const hi = pos.right - INDENT_SNAP_TWIPS
  if (marker === 'firstLine') {
    const indentFirstLine = clamp(abs, 0, hi) - body.left - ind.left
    return { indents: { ...ind, firstLine: indentFirstLine }, attrs: { indentFirstLine } }
  }
  if (marker === 'hanging') {
    const indentLeft = clamp(abs, 0, hi) - body.left
    const indentFirstLine = pos.firstLine - body.left - indentLeft
    return {
      indents: { ...ind, left: indentLeft, firstLine: indentFirstLine },
      attrs: { indentLeft, indentFirstLine },
    }
  }
  // the first-line marker rides along with the box, so it bounds the box too
  const lo = Math.max(0, -ind.firstLine)
  const indentLeft = clamp(abs, lo, Math.max(lo, Math.min(hi, hi - ind.firstLine))) - body.left
  return { indents: { ...ind, left: indentLeft }, attrs: { indentLeft } }
}

/** Margin drag target for one side, keeping at least MIN_BODY_TWIPS of body. */
export function clampMarginDrag(
  side: 'left' | 'right',
  abs: number,
  dims: Pick<RulerDims, 'pageWidth' | 'marginLeft' | 'marginRight'>,
): number {
  if (side === 'left') {
    const max = dims.pageWidth - dims.marginRight - MIN_BODY_TWIPS
    return Math.min(Math.max(abs, 0), Math.max(max, 0))
  }
  const min = dims.marginLeft + MIN_BODY_TWIPS
  return dims.pageWidth - Math.max(Math.min(abs, dims.pageWidth), Math.min(min, dims.pageWidth))
}

/** CSS length (computed px, or a custom property in pt/in/px) to twips. */
export function cssLengthToTwips(value: string | null | undefined): number | null {
  const m = /^\s*(-?[\d.]+)\s*(px|pt|in|cm|mm)?\s*$/.exec(value ?? '')
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  switch (m[2]) {
    case 'pt':
      return Math.round(n * 20)
    case 'in':
      return Math.round(n * 1440)
    case 'cm':
      return Math.round((n / 2.54) * 1440)
    case 'mm':
      return Math.round((n / 25.4) * 1440)
    default:
      return Math.round(n * 15)
  }
}

export const paraAttrsOf = (editor: Editor): Record<string, unknown> =>
  editor.isActive('docHeading')
    ? editor.getAttributes('docHeading')
    : editor.isActive('docListItem')
      ? editor.getAttributes('docListItem')
      : editor.getAttributes('docParagraph')

const caretParagraphDom = (editor: Editor): HTMLElement | null => {
  const $from = editor.state?.selection?.$from
  if (!$from || $from.depth < 1) return null
  const dom = editor.view?.nodeDOM($from.before())
  return dom instanceof HTMLElement ? dom : null
}

/** The first-line indent of a line of text there: a lone equation is drawn without it
 *  (.doc-math-alone), so it is read from an empty copy of the paragraph beside the page. */
function textIndentOf(el: HTMLElement): string {
  const page = el.closest('.doc-page')
  if (!page || !el.classList.contains('doc-math-alone')) return getComputedStyle(el).textIndent
  const twin = page.cloneNode(false) as HTMLElement
  const line = twin.appendChild(el.cloneNode(false) as HTMLElement)
  line.classList.remove('doc-math-alone')
  page.after(twin)
  const indent = getComputedStyle(line).textIndent
  twin.remove()
  return indent
}

/**
 * Word's ruler shows the effective indent: a direct w:ind value when the
 * paragraph has one, else what the style or numbering level lays out (read
 * back from the rendered paragraph so list geometry and style CSS agree).
 */
export function paragraphIndents(editor: Editor): ParagraphIndents {
  const attrs = paraAttrsOf(editor)
  const num = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null
  let left = num(attrs.indentLeft)
  let right = num(attrs.indentRight)
  let firstLine = num(attrs.indentFirstLine)
  if (left === null || right === null || firstLine === null) {
    const el = caretParagraphDom(editor)
    const cs = el ? getComputedStyle(el) : null
    const isList = editor.isActive('docListItem')
    if (el && cs) {
      // a side line and a hanging first line have their room beside the text (para-box.ts)
      const sum = (...lengths: string[]) =>
        lengths.reduce((twips, length) => twips + (cssLengthToTwips(length) ?? 0), 0)
      if (left === null)
        left = sum(cs.marginInlineStart, cs.borderInlineStartWidth, cs.paddingInlineStart)
      if (right === null)
        right = sum(cs.marginInlineEnd, cs.borderInlineEndWidth, cs.paddingInlineEnd)
      if (firstLine === null) {
        const textIndent = cssLengthToTwips(textIndentOf(el)) ?? 0
        if (isList && textIndent <= 0) {
          const hang =
            cssLengthToTwips(cs.getPropertyValue('--li-hang')) ??
            cssLengthToTwips(cs.getPropertyValue('--style-li-hang')) ??
            360
          firstLine = -hang
        } else firstLine = textIndent
      }
    }
  }
  return { left: left ?? 0, right: right ?? 0, firstLine: firstLine ?? 0 }
}

/** In a table Word measures indents from the cell; the cell's content box is
 *  read from the page so the markers line up whatever the zoom. */
export function bodyBounds(editor: Editor, dims: RulerDims): BodyBounds {
  const margins: BodyBounds = {
    left: dims.marginLeft,
    right: dims.pageWidth - dims.marginRight,
    inCell: false,
  }
  const $from = editor.state?.selection?.$from
  if (!$from) return margins
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name
    if (name !== 'docTableCell' && name !== 'docTableHeader') continue
    const cell = editor.view?.nodeDOM($from.before(d))
    const page = cell instanceof HTMLElement ? cell.closest('.doc-page') : null
    if (!(cell instanceof HTMLElement) || !(page instanceof HTMLElement))
      return { ...margins, inCell: true }
    const pageRect = page.getBoundingClientRect()
    if (!(pageRect.width > 0)) return { ...margins, inCell: true }
    const cellRect = cell.getBoundingClientRect()
    const cs = getComputedStyle(cell)
    const scale = dims.pageWidth / pageRect.width
    // computed lengths are unzoomed CSS px, the rects are zoomed viewport px
    const zoom = page.offsetWidth > 0 ? pageRect.width / page.offsetWidth : 1
    const edge = (pad: string, border: string) =>
      ((parseFloat(pad) || 0) + (parseFloat(border) || 0)) * zoom
    const padL = edge(cs.paddingLeft, cs.borderLeftWidth)
    const padR = edge(cs.paddingRight, cs.borderRightWidth)
    return {
      left: Math.round((cellRect.left + padL - pageRect.left) * scale),
      right: Math.round((cellRect.right - padR - pageRect.left) * scale),
      inCell: true,
    }
  }
  return margins
}

/** Shared with the temporary React adapter and the Svelte ruler. */
export interface RulerProps {
  section: SectionSettings
  editor: Editor | null
  onTabStopsChange: (stops: TabStop[] | null, target?: Editor) => void
  onIndentsChange?: (attrs: IndentAttrs, target?: Editor) => void
  onMarginsChange?: (margins: { left: number; right: number }) => void
}
