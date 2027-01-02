// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { isInTable } from '@tiptap/pm/tables'
import type { TabStop } from '@gladoffice/docx-engine'
import { onFontsLoaded } from '@gladoffice/platform/font-loads'
import { rangeSlot } from '../../dom-range'
import { PHASED_CONTENT_SETTLED_EVENT, isPhasedContentPending } from '../../phased-content'
import { SettledParagraphCache } from '../settled-measure'
import { DOC_CSS_COMMITTED_EVENT } from '../shrink-view'

const alignRange = rangeSlot()

// ---- tab stop rendering extension ----

const tabStopPluginKey = new PluginKey<DecorationSet>('tabStops')

export function ptabAlignment(xml: string) {
  if (xml.includes('w:alignment="right"')) return 'right'
  return xml.includes('w:alignment="center"') ? 'center' : 'left'
}

export function ptabLeader(xml: string | undefined) {
  return xml?.match(/w:leader="(dot|hyphen|underscore|middleDot|heavy)"/)?.[1]
}

const TWIPS_PER_PX = 15
/** fallback when the document's settings.xml declares no w:defaultTabStop (Word: 0.5") */
const DEFAULT_TAB_TWIPS = 720

export interface TabStopStorage {
  /** settings.xml w:defaultTabStop (twips); 0 = zero-width default tabs (Word barely advances) */
  defaultTabStopTwips: number | null
}

declare module '@tiptap/core' {
  interface Storage {
    tabStops: TabStopStorage
  }
}

interface MeasuredTab {
  pos: number
  /** CSS tab-size (px) for this tab's decoration span */
  cssSize: number
  leader?: string
  /** run carries the underline mark: browsers do not draw text-decoration
   *  across a tab advance, so the gap gets a border-bottom line instead */
  underlined?: boolean
  /** no room left on the line: render at half a space (the smallest advance
   *  Chromium honours without skipping to the next stop) */
  collapsed?: boolean
  /** right/center/decimal tab whose short segment fits at the stop:
   *  white-space:pre glues the tab to the word after it so a rounding
   *  overflow cannot strand the segment on the next line */
  glue?: boolean
  /** first-line tab inside the hanging area: rendered as a box of this width
   *  (layout px) because no tab-size can express its advance (see measureParagraph) */
  fixed?: number
}

export interface TabTargetInput {
  /** tab position in tab-origin space (layout px) */
  x: number
  minAdv: number
  segWidth: number
  /** this tab's segment plus everything after it up to a hard break */
  restWidth: number
  paraW: number
  stops: Array<{ x: number; val: TabStop['val']; leader?: string }>
  /** default tab grid (layout px); 0 = zero-width default tabs */
  gridPx: number
  /** left indent (tab-origin px) of a paragraph whose first line starts before
   *  it (w:hanging); only passed for tabs on that first line */
  hangingX?: number
  /** the segment can wrap on its own (spaces / CJK): Word keeps the stop and
   *  wraps a segment overflowing the edge by more than a space (probe 2026-09-17) */
  segBreakable?: boolean
}

export interface TabTarget {
  target: number
  val: TabStop['val']
  leader?: string
  collapsed: boolean
  glue: boolean
}

/**
 * Where a tab at `x` lands: the next custom stop, else the default grid.
 * On the first line of a hanging indent Word treats the left indent as an
 * implicit stop: a tab before it lands there unless a custom stop sits in
 * between, and custom stops beyond it are not considered for that tab.
 * Right/decimal/center stops place the segment's end/middle at the stop.
 * A stop that would push the segment past the paragraph width pins it flush
 * to the right edge (Word never wraps such TOC-style lines; Chromium would).
 * In-column left stops advance to the stop and let a segment too wide for
 * the trailing space wrap naturally — but a left stop past the right edge
 * pins too (TOC page numbers), and so does a short segment that still fits
 * flush right of the tab: wrapping it makes non-last lines justify-stretch,
 * whose inflated measurements feed back into ever-larger targets
 * (three-column signature rows). Pinning reserves room for everything after
 * this tab (restWidth), so a run of trailing tabs packs against the edge
 * instead of spilling over. The 1px slack keeps the 0.5px cssSize round-up
 * from re-triggering wrap.
 *
 * Chromium breaks a line after a tab like after a space, so a right-ish tab
 * whose short segment fits at the stop is glued to it (white-space:pre on the
 * tab span: the boundary from a pre tab to the following text is not a break
 * opportunity) and the segment cannot be stranded on the next line by a
 * rounding overflow. A segment that no longer fits before its stop is not
 * glued: Word collapses the tab to zero width and lets the text flow on from
 * the tab's position, wrapping only at the margin — it never pulls the word
 * before the tab down to keep the segment at the stop. Tabs whose remaining
 * line content exceeds half the column keep Chromium's own wrapping.
 */
export function resolveTabTarget(input: TabTargetInput): TabTarget {
  const { x, minAdv, segWidth, restWidth, paraW, gridPx, hangingX } = input
  // Word takes any custom stop strictly ahead, however close: a stop nearer
  // than the minimum advance collapses below instead of being skipped
  let next = input.stops.find((s) => s.x > x + 0.5)
  const inHang = hangingX !== undefined && x < hangingX
  if (inHang && !(next && next.x <= hangingX)) next = { x: hangingX, val: 'left' }
  let target: number
  let val: TabStop['val'] = 'left'
  let leader: string | undefined
  if (next) {
    target = next.x
    val = next.val
    leader = next.leader
  } else if (gridPx > 0) {
    target = (Math.floor((x + minAdv) / gridPx) + 1) * gridPx
  } else {
    // defaultTabStop 0: Word advances the caret imperceptibly (tdf#168607)
    target = x + minAdv
  }
  // decimal is approximated as right (no '.'-splitting)
  if (val === 'right' || val === 'decimal') target -= segWidth
  else if (val === 'center') target -= segWidth / 2
  // no flush-right pin inside the hanging area: Word wraps the first-line
  // text on to the left indent rather than stranding the label
  const overflow = target + segWidth - (paraW - 1)
  if (
    overflow > 0 &&
    (val !== 'left' ||
      target > paraW - 1 ||
      (!inHang && paraW - segWidth - 1 > x && !(input.segBreakable && overflow > minAdv)))
  )
    target = paraW - 1 - restWidth
  let collapsed = false
  if (target < x + minAdv) {
    // no room before the edge: Word collapses the tab to zero width. Chromium
    // skips a tab whose distance to its stop is under half the paragraph
    // font's space width to the *next* stop (a whole tab-size, pushing the
    // segment onto the next line), so the smallest safe advance is half a
    // space plus slack (minAdv = space + 1); font-size 0 does not lift it
    collapsed = true
    target = x + minAdv / 2 + 0.5
  }
  const glue =
    !collapsed && val !== 'left' && val !== 'bar' && segWidth > 0 && restWidth <= paraW / 2
  return { target, val, leader, collapsed, glue }
}

/**
 * Measures every tab character (in any textblock, including table cells) and
 * turns it into a tab-stop jump: the paragraph gets `tab-size: 0` (class
 * has-tab-stops) and each tab char gets an inline decoration with a per-span
 * `tab-size: <length>`. Chromium ignores letter-/word-spacing on tab chars,
 * but honors a length tab-size: the tab advances to the next multiple of it
 * counted from the paragraph's content edge — with size = stop position and
 * the tab left of the stop, it lands exactly on the stop. The tab stays a
 * plain text character, so an ancestor <u>'s underline is drawn across the
 * gap — signature blanks like "By: ____" depend on this.
 *
 * Word measures stops from the text column edge (page margin / cell content
 * edge) while CSS measures from the paragraph content edge, so the paragraph
 * indent (margin/padding-left) is subtracted when converting.
 *
 * Measure → decorate → re-measure converges (a tab's target is absolute, not
 * cumulative) and is guarded by a signature check to avoid dispatch loops.
 */
/** nodes are immutable, so the has-tab verdict per textblock never goes stale */
const paraHasTabCache = new WeakMap<ProseMirrorNode, boolean>()

let spaceMeasureCtx: CanvasRenderingContext2D | null | undefined
/** width of a space glyph in the paragraph's computed font (px, layout space) */
type LineCoords = { left: number; top: number; bottom: number }

/**
 * Width of the text after a tab up to the next tab / paragraph end, for the
 * pin decision below. A segment whose end sits on a later line has wrapped: the
 * endpoints no longer measure it, and being at least the column wide it can
 * never be pinned flush right (prod 013: a claim whose last line ended near the
 * right edge measured a bogus 522px "segment" and pinned its tab to a space).
 */
export function tabSegmentWidth(
  start: LineCoords,
  end: LineCoords,
  paraW: number,
  zoom: number,
): number {
  if (!sameVisualLine(start, end)) return paraW
  return Math.max(0, (end.left - start.left) / zoom)
}

/**
 * Two caret rects sit on one line when either's vertical middle falls inside
 * the other: a plain overlap test also matched consecutive lines whose boxes
 * overlap under a tight line rule (line=177 auto: 20px boxes 15px apart), which
 * read the next line's tab as a same-line continuation.
 */
export function sameVisualLine(
  a: { top: number; bottom: number },
  b: { top: number; bottom: number },
): boolean {
  const midA = (a.top + a.bottom) / 2
  const midB = (b.top + b.bottom) / 2
  return (midA > b.top && midA < b.bottom) || (midB > a.top && midB < a.bottom)
}

function spaceWidthPx(cs: CSSStyleDeclaration): number {
  if (spaceMeasureCtx === undefined)
    spaceMeasureCtx = document.createElement('canvas').getContext('2d')
  if (!spaceMeasureCtx) return 4
  spaceMeasureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  const w = spaceMeasureCtx.measureText(' ').width + (parseFloat(cs.letterSpacing) || 0)
  // 20% headroom: run-level fonts/sizes inside the paragraph may shape wider
  return Math.max(1, w * 1.2)
}

function tabGlyphLeft(view: EditorView, pos: number): number | null {
  const { node, offset } = view.domAtPos(pos, 1)
  if (node.nodeType !== Node.TEXT_NODE || node.nodeValue?.[offset] !== '\t') return null
  const range = document.createRange()
  range.setStart(node, offset)
  range.setEnd(node, offset + 1)
  const rect = range.getClientRects()[0]
  return rect ? rect.left : null
}

/** inner whitespace or CJK text: a wrap opportunity inside the tab segment */
const SEG_BREAKABLE_RE = /\s|[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/

const MEASURE_RETRY_MAX = 10
/**
 * Distinct decoration signatures tolerated between external invalidations
 * (edit / resize / font load). A convergent measure→decorate→re-measure
 * settles within a couple of dispatches; seeing a signature twice (or an
 * ever-drifting stream of new ones) means decorating keeps changing the very
 * layout being measured. Each dispatch re-enters update() synchronously, so
 * an unguarded oscillation recurses until the stack overflows (observed on
 * tab-heavy government forms: the renderer hangs at 100% CPU).
 */
const MEASURE_SIGS_MAX = 8

class TabLayoutView {
  private lastSig = ''
  // an edit measures its own paragraph: one letter in 400 pages with 1,700 tabs took a second
  private results = new SettledParagraphCache<MeasuredTab[]>(
    (tabs, delta) => tabs.map((tab) => ({ ...tab, pos: tab.pos + delta })),
    undefined,
    // decorations move a tab without a change of the node: a list number, a width, a style
    (el) => Array.from(el.attributes, (attribute) => attribute.value).join('|'),
    Infinity, // the signatures below end a layout that does not converge
  )
  private surroundings = ''
  private seenSigs = new Set<string>()
  private frozen = false
  private retryRaf = 0
  private retries = 0
  private resizeObserver?: ResizeObserver
  private lastDomWidth = -1
  private stopFonts: () => void
  // font swaps change text metrics, which shifts every tab's start x
  private onFontsLoaded = () => {
    this.invalidate()
    this.measure()
  }
  private onPhasedSettled = () => {
    this.invalidate()
    this.measure()
  }
  private onDocCss = () => this.results.clear()

  constructor(
    private view: EditorView,
    private storage: TabStopStorage,
  ) {
    this.measure()
    this.stopFonts = onFontsLoaded(this.onFontsLoaded)
    document.addEventListener(PHASED_CONTENT_SETTLED_EVENT, this.onPhasedSettled)
    document.addEventListener(DOC_CSS_COMMITTED_EVENT, this.onDocCss)
    if (typeof ResizeObserver !== 'undefined') {
      // width-only trigger: height changes on every keystroke
      this.resizeObserver = new ResizeObserver(() => {
        const w = this.view.dom.offsetWidth
        if (w === this.lastDomWidth) return
        this.lastDomWidth = w
        this.invalidate()
        this.measure()
      })
      this.resizeObserver.observe(view.dom)
    }
  }

  /** external layout input changed: every paragraph is measured again */
  private invalidate() {
    this.results.clear()
    this.restartConvergence()
  }

  private restartConvergence() {
    this.seenSigs.clear()
    this.frozen = false
  }

  update(view: EditorView, prevState: EditorState) {
    if (view.state.doc !== prevState.doc) {
      this.restartConvergence()
    } else if (
      // selection-only transactions change neither the doc nor tab layout; the
      // plugin-state check keeps the measure→decorate→re-measure convergence alive
      tabStopPluginKey.getState(view.state) === tabStopPluginKey.getState(prevState)
    ) {
      return
    }
    this.measure()
  }

  destroy() {
    this.stopFonts()
    document.removeEventListener(PHASED_CONTENT_SETTLED_EVENT, this.onPhasedSettled)
    document.removeEventListener(DOC_CSS_COMMITTED_EVENT, this.onDocCss)
    this.resizeObserver?.disconnect()
    if (this.retryRaf) cancelAnimationFrame(this.retryRaf)
  }

  /** initial-load dispatches measure before the DOM is measurable; retry on rAF (bounded) */
  private scheduleRetry() {
    if (this.retryRaf || this.retries >= MEASURE_RETRY_MAX) return
    this.retries++
    this.retryRaf = requestAnimationFrame(() => {
      this.retryRaf = 0
      this.measure()
    })
  }

  private measure() {
    if (this.retryRaf) {
      cancelAnimationFrame(this.retryRaf)
      this.retryRaf = 0
    }
    const { view } = this
    // a streamed tail is still landing: measured once, when it has (settled event)
    if (isPhasedContentPending(view)) return
    if (!view.dom.isConnected) {
      this.scheduleRetry()
      return
    }

    const paras: Array<{ node: ProseMirrorNode; pos: number }> = []
    view.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true
      let hasTab = paraHasTabCache.get(node)
      if (hasTab === undefined) {
        hasTab = node.textContent.includes('\t')
        paraHasTabCache.set(node, hasTab)
      }
      if (hasTab) paras.push({ node, pos })
      return false
    })

    const paraRanges: Array<{ from: number; to: number }> = []
    const tabs: MeasuredTab[] = []
    let measurable = false
    // Chromium lays tabs out in left-aligned space and only then justifies the
    // line (Word order too), so justified paragraphs are measured with their
    // justification suspended: the stretched spaces would otherwise inflate
    // every later tab's x and segment width and feed back into the targets.
    // Set only once a paragraph is measured: it restyles the document
    this.noteSurroundings()
    this.results.beginPass(view)
    const topLevel = paras.length > 0 ? SettledParagraphCache.topLevelDom(view) : undefined
    try {
      for (const para of paras) {
        const measure = (el: HTMLElement) => {
          view.dom.classList.add('doc-tabs-measuring')
          return this.measureParagraph(para.node, para.pos, el)
        }
        const dom = topLevel?.get(para.node)
        const measured = this.results.measure(view, para.node, para.pos, measure, dom)
        if (!measured) continue
        measurable = true
        paraRanges.push({ from: para.pos, to: para.pos + para.node.nodeSize })
        tabs.push(...measured)
      }
    } finally {
      view.dom.classList.remove('doc-tabs-measuring')
    }

    if (paras.length > 0 && !measurable) {
      this.scheduleRetry()
      return
    }
    this.retries = 0

    const sig = JSON.stringify([paraRanges, tabs])
    if (sig === this.lastSig) return
    if (this.frozen) return
    if (this.seenSigs.has(sig) || this.seenSigs.size >= MEASURE_SIGS_MAX) {
      // oscillation: keep the current decorations until an edit/resize/font
      // load invalidates, instead of dispatching (and recursing) forever
      this.frozen = true
      console.warn('[docs] tab-stop layout did not converge; keeping current tab decorations')
      return
    }
    this.seenSigs.add(sig)
    this.lastSig = sig

    const old = tabStopPluginKey.getState(view.state)
    if (tabs.length === 0 && paraRanges.length === 0 && (!old || old === DecorationSet.empty))
      return

    const decos: Decoration[] = []
    for (const r of paraRanges)
      decos.push(Decoration.node(r.from, r.to, { class: 'has-tab-stops' }))
    for (const t of tabs) {
      const leader = t.leader && t.leader !== 'none' ? ` doc-tab-leader-${t.leader}` : ''
      const underline = t.underlined ? ' doc-tab-underline' : ''
      const fixed = t.fixed !== undefined
      const collapse = t.collapsed && !fixed ? ' doc-tab-collapse' : ''
      const glue = t.glue && !fixed ? ' doc-tab-glue' : ''
      const box = fixed ? ' doc-tab-fixed' : ''
      decos.push(
        Decoration.inline(t.pos, t.pos + 1, {
          class: `doc-tab${leader}${underline}${collapse}${glue}${box}`,
          style: fixed ? `width:${t.fixed}px` : `tab-size:${t.cssSize}px`,
        }),
      )
    }
    view.dispatch(view.state.tr.setMeta(tabStopPluginKey, decos).setMeta('addToHistory', false))
  }

  /** what shows or hides text from outside (the markup view, formatting marks) is a class
   *  around the editor, and no transaction tells of it */
  private noteSurroundings() {
    let now = String(this.storage.defaultTabStopTwips)
    for (let el = this.view.dom.parentElement; el; el = el.parentElement) now += `|${el.className}`
    if (now !== this.surroundings) this.results.clear()
    this.surroundings = now
  }

  /** null = paragraph not measurable right now (hidden, not mounted...) */
  private measureParagraph(
    node: ProseMirrorNode,
    pos: number,
    el: HTMLElement,
  ): MeasuredTab[] | null {
    const { view } = this
    if (el.offsetWidth === 0) return null
    const rect = el.getBoundingClientRect()
    if (rect.width === 0) return null
    // rects are in screen px (affected by the page zoom transform); widths we
    // emit are layout px, so divide all measured distances by the scale factor
    const zoom = rect.width / el.offsetWidth
    const cs = window.getComputedStyle(el)
    if (cs.direction === 'rtl') return null
    // Word's tab-stop origin: the text column edge (excludes paragraph indent,
    // whether it is margin-left on docParagraph or padding-left on list items)
    const marginLeft = parseFloat(cs.marginLeft) || 0
    const paddingLeft = parseFloat(cs.paddingLeft) || 0
    const paddingRight = parseFloat(cs.paddingRight) || 0
    const originX = rect.left - marginLeft * zoom
    // paragraph right content edge in tab-origin space
    const borderLeft = parseFloat(cs.borderLeftWidth) || 0
    const paraW = marginLeft + borderLeft + el.clientWidth - paddingRight
    // CSS tab-size origin: the paragraph content edge, offset from the column
    // edge by the full indent. Known limit: a hanging list marker that escapes
    // its hang box (--li-tab) shifts Chromium's real anchor by amounts that
    // depend on the rendered marker width; such lines can settle one grid
    // cell off (rare TOC-style list entries with wide roman markers).
    const contentEdge = marginLeft + borderLeft + paddingLeft

    // Chromium expands tabs in left-aligned space and only then shifts the
    // line by text-align (same order as Word). coordsAtPos returns post-shift
    // positions, so measuring a centered/right line inflates every tab's x by
    // the shift — targets grow, the line re-shifts, and the loop never
    // converges (TOC page numbers scatter). Subtract the line's shift: visual
    // line start minus the layout-space start (content edge, plus the first
    // line's text-indent).
    // the doc-tabs-measuring suspension forces computed textAlign to left on
    // already-decorated paragraphs, so the paragraph attr is read first
    const align = (node.attrs?.align as string | null) ?? cs.textAlign
    let lineRects: DOMRect[] | null = null
    let firstLineTop = Infinity
    if (align === 'center' || align === 'right' || align === 'end') {
      const range = alignRange()
      range.selectNodeContents(el)
      lineRects = Array.from(range.getClientRects())
      for (const r of lineRects) if (r.height > 0) firstLineTop = Math.min(firstLineTop, r.top)
    }
    const contentLeft = rect.left + (borderLeft + paddingLeft) * zoom
    const textIndent = parseFloat(cs.textIndent) || 0
    const alignShiftAt = (coords: { top: number; bottom: number }): number => {
      if (!lineRects) return 0
      const mid = (coords.top + coords.bottom) / 2
      let lineLeft = Infinity
      let lineTop = Infinity
      for (const r of lineRects) {
        if (r.top > mid || r.bottom < mid) continue
        lineLeft = Math.min(lineLeft, r.left)
        lineTop = Math.min(lineTop, r.top)
      }
      if (!Number.isFinite(lineLeft)) return 0
      const expected = contentLeft + (lineTop <= firstLineTop + 1 ? textIndent * zoom : 0)
      return Math.max(0, lineLeft - expected)
    }

    // Chromium renders a tab whose distance to the next multiple is smaller
    // than a space glyph by skipping to the following multiple (WebKit rule).
    // Every emitted target must clear that minimum or the rendered advance
    // doubles, the line overflows, and re-measures diverge.
    const minAdv = spaceWidthPx(cs) + 1
    let stops: TabStop[] = []
    const raw = node.attrs?.tabStops as string | null
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) stops = parsed
      } catch {
        /* ignore malformed */
      }
    }
    const stopsPx = stops
      .filter((s) => s.val !== 'clear' && s.val !== 'bar' && Number.isFinite(s.pos))
      // rel stops mirror w:ptab: pos is a percent of the column width
      .map((s) => ({
        x: s.rel === 'margin' ? (s.pos / 100) * paraW : s.pos / TWIPS_PER_PX,
        val: s.val,
        leader: s.leader,
      }))
      .sort((a, b) => a.x - b.x)

    // doc positions of every tab char in this paragraph
    const tabPositions: number[] = []
    const tabUnderlined = new Map<number, boolean>()
    const breakPositions: number[] = []
    node.forEach((child, offset) => {
      if (child.type.name === 'hardBreak') {
        // a break the CSS hides (page/column breaks inside cells) keeps the line
        const dom = view.nodeDOM(pos + 1 + offset) as Element | null
        if (!dom || dom.getClientRects().length > 0) breakPositions.push(pos + 1 + offset)
      }
      if (!child.isText || !child.text) return
      const underlined = child.marks.some((m) => m.type.name === 'underline')
      for (let i = 0; i < child.text.length; i++) {
        if (child.text[i] !== '\t') continue
        const p = pos + 1 + offset + i
        tabPositions.push(p)
        if (underlined) tabUnderlined.set(p, true)
      }
    })

    const paraEnd = pos + node.nodeSize - 1
    // Width of the text between each tab and the next tab (or paragraph end),
    // measured from the tab's END so it excludes the tab's current advance —
    // otherwise the computed target depends on the layout being measured and
    // re-measure never reaches a fixed point.
    const endsAtBreak: boolean[] = []
    const segBreakable: boolean[] = []
    const segWidths = tabPositions.map((tabPos, i) => {
      const segStart = tabPos + 1
      const nextTab = i + 1 < tabPositions.length ? tabPositions[i + 1] : paraEnd
      // a hard break ends the segment on its own line; it is not a wrap
      const nextBreak = breakPositions.find((b) => b >= segStart && b < nextTab)
      endsAtBreak[i] = nextBreak !== undefined
      const segEnd = nextBreak ?? nextTab
      if (segEnd <= segStart) return 0
      segBreakable[i] = SEG_BREAKABLE_RE.test(
        node.textBetween(segStart - pos - 1, segEnd - pos - 1).trim(),
      )
      try {
        return tabSegmentWidth(
          view.coordsAtPos(segStart, 1),
          view.coordsAtPos(segEnd, -1),
          paraW,
          zoom,
        )
      } catch {
        return 0
      }
    })
    // total width of this tab's segment plus everything after it on the line
    const restWidths = [...segWidths]
    for (let i = restWidths.length - 2; i >= 0; i--) {
      if (!endsAtBreak[i]) restWidths[i] += restWidths[i + 1]
    }
    const out: MeasuredTab[] = []
    // analytic chain: x of a tab following another tab on the same visual line
    // is the previous target + segment width. DOM positions of later tabs
    // depend on the very decorations being measured (a tab measured on a
    // wrapped line yields a line-relative x whose tab-size then overshoots to
    // a higher multiple once the line unwraps — a wrap/unwrap 2-cycle the
    // signature guard then freezes mid-flight). The chain removes that
    // dependence; a real line break between tabs resets to the measured x.
    let prevLine: { top: number; bottom: number } | null = null
    let prevEnd = 0
    for (let i = 0; i < tabPositions.length; i++) {
      const tabPos = tabPositions[i]
      let coords: { left: number; top: number; bottom: number }
      try {
        coords = view.coordsAtPos(tabPos, 1)
        // coordsAtPos measures whitespace with an empty-range caret rect, which
        // drifts inside line-height:0 runs (doc-ws-run); the glyph's own rect is exact
        const glyphLeft = tabGlyphLeft(view, tabPos)
        if (glyphLeft !== null) coords = { ...coords, left: glyphLeft }
      } catch {
        continue
      }
      const measuredX = (coords.left - alignShiftAt(coords) - originX) / zoom
      const sameLine = prevLine != null && sameVisualLine(coords, prevLine)
      const x = sameLine ? prevEnd : measuredX
      prevLine = { top: coords.top, bottom: coords.bottom }

      const segWidth = segWidths[i]
      const gridTwips = this.storage.defaultTabStopTwips ?? DEFAULT_TAB_TWIPS
      // first-line tab inside the hanging area (negative text-indent)
      const inHang = textIndent < 0 && x < contentEdge
      const mark = node.nodeAt(tabPos - pos - 1)!.marks.find((m) => m.type.name === 'docPtab')
      let targets: TabTargetInput['stops'] = stopsPx
      if (mark && node.attrs.hfIndex != null) {
        const val = ptabAlignment(mark.attrs.xml)
        const x = val === 'center' ? paraW / 2 : val === 'right' ? paraW : 0
        targets = [{ x, val, leader: ptabLeader(mark.attrs.xml) }]
      }
      const { target, leader, collapsed, glue } = resolveTabTarget({
        x,
        minAdv,
        segWidth,
        restWidth: restWidths[i],
        paraW,
        stops: targets,
        gridPx: gridTwips > 0 ? gridTwips / TWIPS_PER_PX : 0,
        hangingX: inHang ? contentEdge : undefined,
        segBreakable: segBreakable[i],
      })
      // convert the Word-space target to a CSS tab-size: the next multiple of
      // it past the tab's position must be the target itself, so it needs to
      // stay greater than the tab's content-edge-relative x (by the minimum
      // rendered advance, or Chromium skips to the following multiple).
      // Chromium counts 0 (the content edge) as a multiple too, so a tab left
      // of the edge can neither cross it nor reach an arbitrary point before
      // it; such tabs become a box of the exact advance instead
      const cssSize = inHang ? 0 : Math.max(target - contentEdge, x - contentEdge + 0.6, 0.5)
      prevEnd = target + segWidth
      // 0.5px rounding damps measure→decorate→re-measure oscillation
      out.push({
        pos: tabPos,
        cssSize: Math.round(cssSize * 2) / 2,
        leader,
        underlined: tabUnderlined.get(tabPos),
        collapsed,
        glue,
        fixed: inHang ? Math.round((target - x) * 2) / 2 : undefined,
      })
    }
    return out
  }
}

export const TabStopExtension = Extension.create({
  name: 'tabStops',
  addStorage() {
    return { defaultTabStopTwips: null } as TabStopStorage
  },
  addKeyboardShortcuts() {
    // Word: Tab in a body paragraph inserts a tab character (default 0.5"
    // stops, or the paragraph's custom w:tabs). Lists indent and tables move
    // to the next cell — those handlers live on DocListItem / NativeTableSupport
    // and run after this one returns false. An unhandled Tab would leave the
    // editor and cycle the ribbon buttons (a GenOffice issue).
    const insertTab = () => {
      if (!this.editor.isEditable) return false
      if (this.editor.isActive('docListItem')) return false
      if (isInTable(this.editor.state)) return false
      const { state, view } = this.editor
      if (!state.selection.$from.parent.isTextblock) return true
      view.dispatch(state.tr.insertText('\t').scrollIntoView())
      return true
    }
    const swallowShiftTab = () => {
      if (!this.editor.isEditable) return false
      if (this.editor.isActive('docListItem')) return false
      if (isInTable(this.editor.state)) return false
      return true
    }
    return {
      Tab: insertTab,
      'Shift-Tab': swallowShiftTab,
    }
  },
  addProseMirrorPlugins() {
    const storage = this.storage as TabStopStorage
    return [
      new Plugin({
        key: tabStopPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const meta = tr.getMeta(tabStopPluginKey) as Decoration[] | undefined
            if (meta) return DecorationSet.create(tr.doc, meta)
            return old.map(tr.mapping, tr.doc)
          },
        },
        props: {
          decorations(state) {
            return this.getState(state)
          },
        },
        view: (view) => new TabLayoutView(view, storage),
      }),
    ]
  },
})
