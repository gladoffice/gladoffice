// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { Decoration, type DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { sameLine } from './justify-shrink'
import { ShrinkView, shrinkPlugin, lineMeasure } from './shrink-view'
import { rangeSlot } from '../dom-range'

/**
 * Word's CJK line breaking (settings characterSpacingControl =
 * compressPunctuation) pulls extra characters onto a line by compressing the
 * line's blank-half punctuation (、。, closing and opening brackets). Chromium
 * neither compresses nor pulls, so Japanese documents wrap earlier than Word,
 * fit fewer characters per line, and drift pages apart.
 *
 * Word for Mac probes (2026-09-01, MS Mincho 10.5pt, w:jc="both"):
 * - doNotCompress: no compression ever; every line stretches uniformly.
 * - compressPunctuation: a full line's compressible punctuation shrinks by a
 *   uniform per-glyph amount sized to the line's deficit; other glyphs keep
 *   their natural advance (no stretch on compressed lines); the ragged last
 *   line never compresses.
 * - Pull decisions: a voluntary pull (next char is an ordinary ideograph)
 *   compresses lightly (observed accepted up to ~0.252em, declined from ~0.286em per
 *   glyph); a kinsoku pull (the following character is a closing punctuation
 *   that cannot start a line) compresses as far as needed, observed to about
 *   half width (JIS compression floor).
 * - Alignment matters only under the Word 2013+ layout (settings
 *   compatibilityMode >= 15): there a left-aligned paragraph never pulls or
 *   compresses, a trailing 、。 that does not fit takes its predecessor down
 *   with it (Yu Mincho 11pt / Meiryo 14pt probes, 2026-09-04). Legacy modes
 *   (compatibilityMode 14 and below) pull on every alignment and the
 *   compressed line ends flush at the margin — SAS batch 2 sample 068,
 *   Meiryo 14pt, compat 14. Opening brackets lose their leading blank
 *   alongside the closing glyphs, but do not make a pull admissible (a
 *   voluntary pull was declined at 0.22em over an opening bracket + two
 *   closing glyphs, while over the two closing glyphs alone it exceeds the
 *   cap).
 * - Without compressPunctuation (doNotCompress or no characterSpacingControl;
 *   MS Mincho 10.5pt probes 2026-09-05, SAS batch 2 sample 005) nothing
 *   compresses, but a single trailing stop or closing bracket that does not
 *   fit hangs into the margin: its origin sits exactly at the text edge and
 *   the line's other glyphs stretch to the margin. Only the last glyph hangs,
 *   only when everything before it fits, on the same alignments compression
 *   applies to (justified under compat 15, every alignment under legacy).
 *   Under compressPunctuation that trailing stop is compressed to half width
 *   instead, even when it is the line's only compressible glyph.
 * - All of it is gated on the run's effective w:lang w:eastAsia (run rPr >
 *   character style > paragraph style chain > docDefaults; the paragraph mark
 *   does not count): under en-US / ko-KR Word neither hangs nor compresses
 *   nor applies kinsoku — the next line simply starts with the 。 (probes
 *   2026-09-05). No w:lang anywhere keeps the East Asian rules.
 *
 * Re-created as display-only inline decorations: the affected line's
 * compressible punctuation gets negative letter-spacing (opening brackets a
 * negative left margin, their blank half leads the glyph) so Chromium's greedy
 * breaker takes the same characters; pagination measures the decorated DOM.
 */

/** trailing-blank punctuation Word compresses (JIS stops and closing brackets) */
const COMPRESSIBLE_CLOSE = new Set('、。，．」）』】｝〕》〉〗〙')
/** leading-blank opening brackets */
const COMPRESSIBLE_OPEN = new Set('「（『【｛〔《〈〖〘')
const COMPRESSIBLE = new Set([...COMPRESSIBLE_CLOSE, ...COMPRESSIBLE_OPEN])
/** Word's default line-start kinsoku (JIS closers, ASCII closers included) */
const KINSOKU_CLOSE = new Set([
  ...COMPRESSIBLE_CLOSE,
  ...'！？：；ー々',
  ...'!%),.:;?]}\u2019\u201d',
])
const OPENERS = new Set([...COMPRESSIBLE_OPEN, ...'([{\u2018\u201c'])

/** Chromium glues these to their predecessor whatever the language: pulling
 *  the character before them drags them along */
export function forbidsLineStart(ch: string): boolean {
  return KINSOKU_CLOSE.has(ch)
}
export function forbidsLineEnd(ch: string): boolean {
  return OPENERS.has(ch)
}

export function isCompressible(ch: string): boolean {
  return COMPRESSIBLE.has(ch)
}

/** Word applies its East Asian line rules under a CJK w:lang w:eastAsia or none at all */
export function usesEastAsianRules(eastAsiaLang: string | null | undefined): boolean {
  return !eastAsiaLang || /^(ja|zh)(-|$)/i.test(eastAsiaLang)
}

/** decoration style compressing one glyph by perChar px (baseLs: inherited letter-spacing it replaces) */
export function shrinkStyle(ch: string, perChar: number, baseLs: number): string {
  const px = (v: number) => Math.round(v * 100) / 100
  return COMPRESSIBLE_OPEN.has(ch)
    ? `margin-left:${px(-perChar)}px`
    : `letter-spacing:${px(baseLs - perChar)}px`
}
const OBJECT = '\ufffc'
const CJK_RE = /[⺀-〿぀-ヿㇰ-䶿一-鿿豈-﫿＀-￯]/

/** voluntary pull cap: Word accepted 25.2% and declined 28.6% per glyph (probes) */
const VOLUNTARY_CAP = 0.27
/** kinsoku-forced pull: down to the JIS half-width floor */
const FORCED_CAP = 0.5
/** total overshoot (px) so Chromium's breaker definitely pulls */
const SHRINK_EPS = 0.5
/** measurement noise floor (px) */
const NOISE = 0.25
/** paragraphs beyond this many characters skip (per-char measurement cost); plain East
 *  Asian ones hang in one pass, so long ones converge too (09-large-paragraph: 5,400) */
const PARA_CHAR_BUDGET = 20000

export interface CjkPunctShrinkStorage {
  /** settings.xml characterSpacingControl compresses punctuation */
  enabled: boolean
  /** no compressPunctuation: a trailing stop that does not fit hangs into the margin */
  hangPunct: boolean
  /** settings.xml compatibilityMode < 15: Word 2010 layout also pulls on unjustified lines */
  legacyLayout: boolean
  /** docDefaults w:lang w:eastAsia: the fallback of the run / paragraph-style chain */
  docEastAsiaLang: string | null
}

export { DOC_CSS_COMMITTED_EVENT } from './shrink-view'

export function measuresAlignment(textAlign: string, legacyLayout: boolean): boolean {
  return textAlign === 'justify' || legacyLayout
}

declare module '@tiptap/core' {
  interface Storage {
    cjkPunctShrink: CjkPunctShrinkStorage
  }
}

export const cjkPunctShrinkPluginKey = new PluginKey<DecorationSet>('cjkPunctShrink')

interface CharBox {
  ch: string
  from: number
  /** the run's effective East Asian language enables Word's line rules for this glyph */
  ea: boolean
  /** natural advance (layout px), independent of active decorations */
  width: number
  /** where it stands in the DOM */
  dom: Node
  i: number
  top: number
  bottom: number
  left: number
  /** Rendered right edge for mapped text, natural advance from the caret otherwise. */
  right: number
}

const shiftShrinks = (r: MeasuredShrink[], d: number) => r.map((s) => ({ ...s, from: s.from + d }))

const isPunct = (c: CharBox) => c.ea && COMPRESSIBLE.has(c.ch)
const isClose = (c: CharBox) => c.ea && COMPRESSIBLE_CLOSE.has(c.ch)
const isKinsokuClose = (c: CharBox) => c.ea && KINSOKU_CLOSE.has(c.ch)

interface MeasuredShrink {
  from: number
  ch: string
  perChar: number
  /** paragraph base letter-spacing (px, docGrid charSpace): the decoration's
   *  own letter-spacing replaces the inherited value, so it must fold it in */
  baseLs: number
}

export interface ShrinkLineChars {
  /** natural width of the line's characters */
  natural: number
  /** rendered (justified) width the line fills */
  avail: number
  /** closing compressible glyphs on the line (Word's admissibility pool) */
  punctCount: number
  /** opening brackets on the line: they share the compression but not the pool */
  openCount?: number
  /** average natural advance of the closing glyphs (cap base; one body size per line in practice) */
  avgPunctW: number
  /** natural widths of the pull candidate chain (next line's leading chars); empty = no candidate */
  candWidths: number[]
  /** closing glyphs inside the chain (they join the line's pool once pulled) */
  candPunctCount: number
  /** the chain drags a kinsoku-close character that cannot start a line */
  forced: boolean
}

export interface HangLineChars {
  natural: number
  avail: number
  /** the line's last glyph already hangs (decorated), so everything before it fits */
  hung: boolean
  /** natural widths of the pull candidate chain; empty = no candidate */
  candWidths: number[]
  /** the chain ends with a stop / closing bracket that may hang */
  candEndsWithStop: boolean
}

/** Word's hang rule (no compressPunctuation): the chain's trailing stop hangs
 *  at zero advance once everything before it fits the line. */
export function decideCjkHang(line: HangLineChars): 'keep' | 'pull' | null {
  if (line.hung) return line.natural > line.avail - NOISE ? 'keep' : null
  if (!line.candEndsWithStop || line.candWidths.length === 0) return null
  const body = line.candWidths.slice(0, -1).reduce((s, w) => s + w, 0)
  return line.natural + body <= line.avail + NOISE ? 'pull' : null
}

/**
 * Word's hang rule over a whole paragraph in one pass (`simulateCjkHangs`): the
 * greedy breaker Chromium runs, with a trailing stop that does not fit hung at zero
 * advance. Measured line by line, each hang re-broke every later line, so a long
 * paragraph needed a round per hang and stopped converging after the view's 12
 * convergence rounds (shrink-view.ts; 09-large-paragraph: the 17th stop on page 2 wrapped).
 * Only plain East Asian text (no spaces, Latin or other scripts, whose break
 * opportunities this does not model); null otherwise. Returns the hung indexes.
 */
export function simulateCjkHangs(
  chars: ReadonlyArray<{ ch: string; ea: boolean; width: number }>,
  firstLine: number,
  otherLines: number,
): number[] | null {
  for (const { ch, ea } of chars)
    if (ch !== OBJECT && (!ea || !(CJK_RE.test(ch) || KINSOKU_CLOSE.has(ch)))) return null
  if (chars.some((c) => /\s/.test(c.ch) || /[!%),.:;?\]}([{]/.test(c.ch))) return null
  const hung: number[] = []
  let start = 0
  let x = 0
  let avail = firstLine
  let i = 0
  while (i < chars.length) {
    const c = chars[i]!
    if (x + c.width <= avail + NOISE) {
      x += c.width
      i++
      continue
    }
    const next = chars[i + 1]
    if (i > start && COMPRESSIBLE_CLOSE.has(c.ch) && !(next && forbidsLineStart(next.ch))) {
      hung.push(i)
      i++
    } else {
      // the breaker keeps a closer with its predecessor and an opener with its successor
      let at = i
      while (
        at > start + 1 &&
        (forbidsLineStart(chars[at]!.ch) || forbidsLineEnd(chars[at - 1]!.ch))
      )
        at--
      i = at > start ? at : i + 1
    }
    start = i
    x = 0
    avail = otherLines
  }
  return hung
}

/** The glyphs a decided amount lands on: the line's own punctuation (closers
 *  and openers) when it has a closer to compress, otherwise the pulled chain's
 *  stops alone — decideCjkShrinks sized the amount for exactly those. */
export function shrinkTargets<T>(line: ShrinkLineChars, own: T[], cand: T[]): T[] {
  return line.punctCount === 0 ? cand : own
}

/**
 * Word's pull/keep rule over measured lines. Returns the per-glyph compression
 * (px) to decorate onto the line's current compressible glyphs, or null.
 * Admissibility is judged over the post-pull pool of closing glyphs (pulled
 * punctuation joins the line), but the emitted amount spreads the whole
 * deficit over the compressible glyphs that exist now, opening brackets
 * included — once Chromium re-breaks, the keep path re-balances.
 */
export function decideCjkShrinks(lines: ShrinkLineChars[]): Array<number | null> {
  return lines.map((line) => {
    if (line.avgPunctW <= 0) return null
    const overflow = line.natural - line.avail
    if (line.punctCount === 0) {
      // the pulled stop is the line's only compressible glyph: it absorbs the
      // whole deficit itself (Word halves it), so the amount lands on the chain
      if (overflow > NOISE || !line.forced || line.candPunctCount === 0) return null
      const deficit = overflow + line.candWidths.reduce((s, w) => s + w, 0)
      if (deficit <= NOISE) return null
      const perGlyph = (deficit + SHRINK_EPS) / line.candPunctCount
      return perGlyph <= FORCED_CAP * line.avgPunctW ? perGlyph : null
    }
    const spread = line.punctCount + (line.openCount ?? 0)
    if (overflow > NOISE) {
      // the line already holds characters pulled by a previous round: keep the
      // compression that fits them (recomputed fresh from natural advances)
      const total = overflow + SHRINK_EPS
      return total / line.punctCount <= FORCED_CAP * line.avgPunctW ? total / spread : null
    }
    if (line.candWidths.length === 0) return null
    const deficit = overflow + line.candWidths.reduce((s, w) => s + w, 0)
    if (deficit <= NOISE) return null
    const pool = line.punctCount + line.candPunctCount
    const capFrac = line.forced ? FORCED_CAP : VOLUNTARY_CAP
    if ((deficit + SHRINK_EPS) / pool > capFrac * line.avgPunctW) return null
    return (deficit + SHRINK_EPS) / spread
  })
}

interface TextSlot {
  dom: Text | HTMLElement
  from: number
  ea: boolean
}

/**
 * The paragraph's DOM text nodes mapped to document positions. Valid only when
 * the DOM text is exactly the node's text in order (decorations split text
 * nodes but never add characters); widget text, cursor wrappers or other
 * atoms make it null and the caller falls back to view.coordsAtPos. The direct
 * map avoids ProseMirror's per-position descent through every top-level
 * block, which made per-character measurement scale with document size.
 */
export function mapTextNodes(
  el: HTMLElement,
  node: ProseMirrorNode,
  pos: number,
  eaOf: (child: ProseMirrorNode) => boolean,
): { slots: TextSlot[]; breaks: number[] } | null {
  const pieces: Array<{ text: string; from: number; ea: boolean }> = []
  const breaks: number[] = []
  let atom = false
  node.forEach((child, offset) => {
    const from = pos + 1 + offset
    const name = child.type.name
    if (child.isText) pieces.push({ text: child.text!, from, ea: eaOf(child) })
    else if (name === 'hardBreak') breaks.push(from)
    else if (name === 'docNoteRef' || (name === 'docInlineImage' && !child.attrs.wrap))
      pieces.push({ text: OBJECT, from, ea: true })
    else atom = true
  })
  if (atom) return null
  const slots: TextSlot[] = []
  let pi = 0
  let off = 0
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const tn = n as Text | HTMLElement
    if (tn instanceof HTMLElement && !tn.matches('.doc-note-ref, .doc-inline-img')) continue
    if (tn.parentElement!.matches('.doc-note-ref, .doc-field-result')) continue
    const data = tn instanceof Text ? tn.data : OBJECT
    if (!data) continue
    const piece = pieces[pi]
    if (!piece || off + data.length > piece.text.length) return null
    if (piece.text.substr(off, data.length) !== data) return null
    slots.push({ dom: tn, from: piece.from + off, ea: piece.ea })
    off += data.length
    if (off === piece.text.length) {
      pi++
      off = 0
    }
  }
  return pi === pieces.length ? { slots, breaks } : null
}

const charRange = rangeSlot()

const candidateCache = new WeakMap<ProseMirrorNode, boolean>()
/** CJK paragraph with something to compress, within the per-char measurement budget */
function isCandidate(node: ProseMirrorNode): boolean {
  let is = candidateCache.get(node)
  if (is === undefined) {
    const text = node.textContent
    is = text.length <= PARA_CHAR_BUDGET && CJK_RE.test(text)
    if (is) {
      is = false
      for (const ch of text) {
        if (COMPRESSIBLE.has(ch)) {
          is = true
          break
        }
      }
    }
    candidateCache.set(node, is)
  }
  return is
}

let measureCtx: CanvasRenderingContext2D | null | undefined
const advanceCache = new Map<string, Map<string, number>>()

function fontOf(cs: CSSStyleDeclaration): string {
  return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
}

function charAdvancePx(font: string, ch: string): number {
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return 0
  let perFont = advanceCache.get(font)
  if (!perFont) advanceCache.set(font, (perFont = new Map()))
  let w = perFont.get(ch)
  if (w === undefined) {
    measureCtx.font = font
    // Blink snaps each advance up to a LayoutUnit; raw floats undercount a
    // 40-glyph line by ~0.5px, enough to miss a pull
    w = Math.ceil(measureCtx.measureText(ch).width * 64) / 64
    perFont.set(ch, w)
  }
  return w
}

class CjkPunctShrinkView extends ShrinkView<MeasuredShrink> {
  /** pulls that took nothing up, by paragraph: asked again they would never settle */
  private pulledInVain = new WeakMap<ProseMirrorNode, Set<string>>()

  constructor(
    view: EditorView,
    private storage: CjkPunctShrinkStorage,
  ) {
    super(view, {
      key: cjkPunctShrinkPluginKey,
      name: 'cjk-punct-shrink',
      enabled: () => storage.enabled || storage.hangPunct,
      shift: shiftShrinks,
      signature: (s) => [s.from, s.perChar, s.baseLs],
      decoration: (s) =>
        Decoration.inline(s.from, s.from + 1, {
          class: storage.enabled ? 'doc-cjkshrink' : 'doc-cjkshrink doc-cjkhang',
          style:
            shrinkStyle(s.ch, s.perChar, s.baseLs) +
            (storage.enabled ? '' : `;--doc-stop-width:${s.perChar}px`),
        }),
      // canvas advances measured before a @font-face finished loading are stale
      fontsLoaded: () => {
        advanceCache.clear()
        this.pulledInVain = new WeakMap()
      },
    })
    this.start()
  }

  protected isCandidate(node: ProseMirrorNode): boolean {
    // justification usually comes from the paragraph style, not a direct
    // attr: filter on the rendered alignment in measureParagraph instead
    return isCandidate(node)
  }

  protected measureParagraph(
    node: ProseMirrorNode,
    pos: number,
    el: HTMLElement,
  ): MeasuredShrink[] | null {
    const { view } = this
    if (el.offsetWidth === 0) return null
    const rect = el.getBoundingClientRect()
    if (rect.width === 0) return null
    const zoom = rect.width / el.offsetWidth
    const cs = window.getComputedStyle(el)
    if (cs.direction === 'rtl') return []
    if (!measuresAlignment(cs.textAlign, this.storage.legacyLayout)) return []
    if (!this.storage.enabled && node.attrs.overflowPunct === false) return []
    const justified = cs.textAlign === 'justify'
    // docGrid charSpace letter-spacing (inherited): canvas advances don't see
    // it, so natural per-char advances add it back (Word compresses relative
    // to the grid advance — the caps below scale with it automatically)
    const baseLs = parseFloat(cs.letterSpacing) || 0
    // content-box width: capacity reference for the ragged last line, whose
    // rendered extent shrinks with its own compression (using it would ratchet
    // the keep amount by EPS every round)
    const { turn, contentW } = lineMeasure(el, cs)
    const textIndent = parseFloat(cs.textIndent) || 0
    const paraLang = (node.attrs.eaLang as string | null) ?? this.storage.docEastAsiaLang

    // per-character boxes: character rects give the line geometry (straight
    // off the DOM text when it maps cleanly, else via caret coords, both
    // surviving decoration-split text nodes); natural advances come from
    // canvas metrics so active shrink decorations do not feed back into the
    // next round
    const chars: CharBox[] = []
    let breakPositions: number[] = []
    const paraFont = fontOf(cs)
    const fontCache = new Map<Element, string>()
    const fontAt = (parent: Element | null): string => {
      if (!parent || parent === el) return paraFont
      const ea = parent.parentElement === el && parent.classList.contains('doc-east-asian-font')
      const key = ea ? el : parent
      let font = fontCache.get(key)
      if (!font) {
        font = fontOf(window.getComputedStyle(parent))
        fontCache.set(key, font)
      }
      return font
    }
    const eaOf = (child: ProseMirrorNode): boolean => {
      const runLang = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs.eaLang as
        string | null | undefined
      return usesEastAsianRules(runLang ?? paraLang)
    }
    // what `width` lacks, asked only of a line whose stop hangs: let go in vain, the stop would
    // take a character to the next line
    const extraOf = ({ dom, i, ch }: CharBox): number => {
      if (!(dom instanceof Text) || ch === OBJECT) return 0
      const parent = dom.parentElement!
      // the decoration's own spacing replaces the run's
      const run = parent.closest('.doc-cjkshrink')?.parentElement ?? parent
      const spacing = (parseFloat(getComputedStyle(run).letterSpacing) || 0) - baseLs
      // half of the gap is this margin, half text-autospace
      const pad = i === 0 ? parent.closest('.doc-autospace-pad') : null
      const { marginInlineStart, textAutospace } = getComputedStyle(pad ?? parent)
      const gap = pad ? (textAutospace ? 2 : 1) * parseFloat(marginInlineStart) || 0 : 0
      if (!COMPRESSIBLE.has(ch)) return spacing + gap
      // alone, a stop can come from another fallback face than between ideographs
      const font = fontAt(parent)
      const between = charAdvancePx(font, `字${ch}字`) - charAdvancePx(font, '字字')
      return spacing + gap + Math.max(0, between - charAdvancePx(font, ch))
    }
    let bail = false
    const mapped = mapTextNodes(el, node, pos, eaOf)
    // caret coords do not say where an upright line runs
    if (!mapped && turn) return []
    const range = charRange()
    const boxAt = (dom: Text | Element, i: number) => {
      if (!(dom instanceof Text)) return dom.getBoundingClientRect()
      range.setStart(dom, i)
      range.setEnd(dom, i + 1)
      return range.getBoundingClientRect()
    }
    const glyphs = []
    if (mapped) {
      breakPositions = mapped.breaks
      for (const slot of mapped.slots) {
        const parent = slot.dom.parentElement!
        const field = !this.storage.enabled && parent.closest('.doc-ref-field')
        // a field of one word does not wrap
        const whole =
          field && (parent.closest('.doc-field-cached') || /^[!-~]+$/.test(field.textContent!))
        const dom = whole ? field : slot.dom
        const font = fontAt(parent)
        const data = dom instanceof Text ? dom.data : OBJECT
        for (let i = 0; i < data.length; i++) {
          let ch = data[i]
          if ((field && !CJK_RE.test(ch)) || (ch === '\t' && !this.storage.enabled)) ch = OBJECT
          const box = ch === OBJECT ? boxAt(dom, i) : null
          const width = box
            ? (turn ? box.height : box.width) / zoom
            : charAdvancePx(font, ch) + baseLs
          glyphs.push({ ch, from: slot.from + i, ea: slot.ea, width, dom, i, box })
        }
      }
    }
    // positions map linearly inside one DOM text node: only re-resolve at its end
    let dp: { node: Node; offset: number; pos: number } | null = null
    if (!mapped)
      node.forEach((child, offset) => {
        if (bail || !child.isText || !child.text) {
          // Unmapped atoms have no advance in the caret coordinates.
          if (!child.isText && child.type.name !== 'hardBreak') bail = true
          else if (!child.isText) breakPositions.push(pos + 1 + offset)
          return
        }
        const base = pos + 1 + offset
        const ea = eaOf(child)
        for (let i = 0; i < child.text.length; i++) {
          const from = base + i
          let a: { top: number; bottom: number; left: number; right: number }
          try {
            a = view.coordsAtPos(from, 1)
          } catch {
            bail = true
            return
          }
          dp =
            dp &&
            dp.pos + 1 === from &&
            dp.node.nodeType === Node.TEXT_NODE &&
            dp.offset + 1 < (dp.node as Text).length
              ? { node: dp.node, offset: dp.offset + 1, pos: from }
              : { ...view.domAtPos(from, 1), pos: from }
          const parent =
            dp.node.nodeType === Node.TEXT_NODE
              ? dp.node.parentElement
              : (dp.node as Element | null)
          const width = charAdvancePx(fontAt(parent), child.text[i]) + baseLs
          chars.push({
            ch: child.text[i],
            from,
            ea,
            width,
            top: a.top,
            bottom: a.bottom,
            left: a.left,
            right: a.left + width * zoom,
            dom: dp.node,
            i: dp.offset,
          })
        }
      })
    if (bail) return []
    if (!this.storage.enabled && breakPositions.length === 0) {
      const text = mapped ? glyphs : chars
      const hung = simulateCjkHangs(text, contentW - textIndent, contentW)
      if (hung)
        return hung.map((k) => {
          const { from, ch, width } = text[k]
          return { from, ch, perChar: width, baseLs }
        })
    }
    // Line-by-line hanging can leave a stop inside a rebroken vertical line.
    if ((!this.storage.enabled && turn) || mapped?.slots.some((s) => s.dom instanceof HTMLElement))
      return []
    for (const { ch, from, ea, width, dom, i, box } of glyphs) {
      const drawn = box ?? boxAt(dom, i)
      const { top, bottom, left, right } = turn ? turn(drawn) : drawn
      chars.push({ ch, from, ea, width, top, bottom, left, right, dom, i })
    }

    // group into rendered lines
    const lines: CharBox[][] = []
    let cur: CharBox[] | null = null
    for (const c of chars) {
      if (cur && sameLine(cur[cur.length - 1], c) && c.left >= cur[0].left - 1) {
        cur.push(c)
      } else {
        cur = [c]
        lines.push(cur)
      }
    }
    // a paragraph a previous round collapsed onto a single line must keep its
    // compression (keep path against the content box), so only empty bails
    if (lines.length === 0) return []

    const active = cjkPunctShrinkPluginKey.getState(view.state)
    const decorated = (c: CharBox) => (active?.find(c.from, c.from + 1).length ?? 0) > 0
    const punctBoxesPerLine: CharBox[][] = []
    const candPunctBoxesPerLine: CharBox[][] = []
    const hangModels: HangLineChars[] = []
    const lastGlyphs: CharBox[] = []
    const lineModels: ShrinkLineChars[] = lines.map((line, k) => {
      const natural = line.reduce((s, c) => s + c.width, 0)
      const left = Math.min(...line.map((c) => c.left))
      // rendered right edge: the caret after the line's last character
      const lastChar = line[line.length - 1]
      let right = mapped ? lastChar.right : Math.max(...line.map((c) => c.right))
      if (!mapped) {
        try {
          right = view.coordsAtPos(lastChar.from + 1, -1).left
        } catch {
          /* keep the advance-based fallback */
        }
      }
      const punctBoxes = line.filter(isPunct)
      const closeBoxes = punctBoxes.filter(isClose)
      punctBoxesPerLine.push(punctBoxes)
      // pull candidate: the next line's first char plus any kinsoku-close run
      // it would drag along (those cannot start the shortened next line) and
      // the character after an opening bracket (which cannot end a line);
      // a hard break between the lines forbids pulling entirely
      const next = lines[k + 1]
      const brBetween = next && breakPositions.some((p) => p > lastChar.from && p < next[0].from)
      const candWidths: number[] = []
      const candPunctBoxes: CharBox[] = []
      let forced = false
      let candLast: CharBox | null = null
      if (k < lines.length - 1 && next && next.length > 0 && !brBetween) {
        candWidths.push(next[0].width)
        candLast = next[0]
        let j = 1
        while (
          j < next.length &&
          (forbidsLineStart(next[j].ch) || forbidsLineEnd(next[j - 1].ch))
        ) {
          candWidths.push(next[j].width)
          candLast = next[j]
          if (isClose(next[j])) candPunctBoxes.push(next[j])
          if (isKinsokuClose(next[j])) forced = true
          j++
        }
      }
      candPunctBoxesPerLine.push(candPunctBoxes)
      const capBoxes = closeBoxes.length > 0 ? closeBoxes : candPunctBoxes
      // ragged lines (unjustified, the last one, or one ended by a hard break)
      // report their own compressed extent, which would ratchet the keep
      // amount — measure those against the paragraph content box instead
      const ragged = !justified || k === lines.length - 1 || brBetween
      const avail = ragged ? contentW - (k === 0 ? textIndent : 0) : (right - left) / zoom
      // spaces after a hung stop stay on its line, in the margin
      let end = line.length
      while (end > 1 && line[end - 1].ch === ' ') end--
      const stop = line[end - 1]
      lastGlyphs.push(stop)
      const hung = isClose(stop) && decorated(stop)
      hangModels.push({
        natural: hung
          ? line.reduce((s, c, i) => (i < end ? s + c.width + extraOf(c) : s), 0)
          : natural,
        avail: hung && !ragged && mapped ? (stop.right - left) / zoom : avail,
        hung,
        candWidths,
        candEndsWithStop: candLast !== null && isClose(candLast),
      })
      return {
        natural,
        avail,
        punctCount: closeBoxes.length,
        openCount: punctBoxes.length - closeBoxes.length,
        avgPunctW:
          capBoxes.length > 0 ? capBoxes.reduce((s, c) => s + c.width, 0) / capBoxes.length : 0,
        candWidths,
        candPunctCount: candPunctBoxes.length,
        forced,
      }
    })

    const out: MeasuredShrink[] = []
    if (!this.storage.enabled) {
      const vain = this.pulledInVain.get(node) ?? new Set()
      this.pulledInVain.set(node, vain)
      lines.forEach((line, k) => {
        const decision = decideCjkHang(hangModels[k])
        if (decision === null) return
        const last = hangModels[k].candWidths.length - 1
        const stop = decision === 'keep' ? lastGlyphs[k] : lines[k + 1][last]
        if (decision === 'pull') {
          // hanging already and still on the next line: what stands before it has no room here
          const before = [...line, ...lines[k + 1].slice(0, last)]
          const widths = before.map((c) => (c.width + extraOf(c)).toFixed(2))
          const key = [contentW, rect.width.toFixed(2), line[0].from - pos, ...widths].join()
          // but for a page that ends between the two
          const joined = stop.top - line[0].bottom < stop.bottom - stop.top
          if (joined && decorated(stop)) vain.add(key)
          if (vain.has(key)) return
        }
        out.push({ from: stop.from, ch: stop.ch, perChar: stop.width, baseLs })
      })
      return out
    }
    const decisions = decideCjkShrinks(lineModels)
    for (let k = 0; k < decisions.length; k++) {
      const perGlyph = decisions[k]
      if (perGlyph === null) continue
      const perChar = Math.round(perGlyph * 100) / 100
      if (perChar <= 0) continue
      const boxes = shrinkTargets(lineModels[k], punctBoxesPerLine[k], candPunctBoxesPerLine[k])
      for (const c of boxes) out.push({ from: c.from, ch: c.ch, perChar, baseLs })
    }
    return out
  }
}

export const CjkPunctShrinkExtension = Extension.create({
  name: 'cjkPunctShrink',
  addStorage(): CjkPunctShrinkStorage {
    return { enabled: false, hangPunct: false, legacyLayout: false, docEastAsiaLang: null }
  },
  addProseMirrorPlugins() {
    const storage = this.storage as CjkPunctShrinkStorage
    return [
      shrinkPlugin(
        cjkPunctShrinkPluginKey,
        (editorView) => new CjkPunctShrinkView(editorView, storage),
      ),
    ]
  },
})
