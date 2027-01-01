// SPDX-License-Identifier: Apache-2.0
// Text that does not fit shrinks (docs/spec/template-semantics.md, Keeping content): the
// largest of PowerPoint's shrink steps whose height fits, measured before the page is
// drawn. The measurer is injected: Pretext in the browser, a fixed one in unit tests.
import { SHRINK_STEPS, fitted } from '../text/autofit'
import { fontStack } from '@gladoffice/fonts/fallback'
import { hostedWidth } from '@gladoffice/fonts/hosted'
import { keepsWords } from '../text/korean'
import { resolveStyle, textParagraphs, type ResolvedRunStyle } from '../text/runs'
import type { TextElement } from '../types'

/** a run as a canvas measures it */
export interface FontRun {
  text: string
  /** CSS font shorthand */
  font: string
  /** px */
  letterSpacing: number
  /** the box breaks between words only (text/korean.ts); the same for all its runs */
  keepWords?: boolean
}

export interface LineMeasurer {
  /** the lines one paragraph takes at this width */
  lines(runs: FontRun[], maxWidth: number): number
  /** the widest line of one paragraph that is not wrapped (its own line breaks only), px */
  width?(runs: FontRun[]): number
}

/** a list's marker column and each level's indent, em (text/dom.ts, canvas/bridge.ts) */
const INDENT_EM = 1.4

/** the font shorthand's widths, percent: it takes no other */
const WIDTHS: [keyword: string, percent: number][] = [
  ['ultra-condensed', 50],
  ['extra-condensed', 62.5],
  ['condensed', 75],
  ['semi-condensed', 87.5],
  ['normal', 100],
  ['semi-expanded', 112.5],
  ['expanded', 125],
  ['extra-expanded', 150],
  ['ultra-expanded', 200],
]

/**
 * A run's font as every measurer takes it. A width between two of the shorthand's steps
 * names the wider one, so that a text measured to fit does.
 */
export function cssFont(
  s: Pick<ResolvedRunStyle, 'italic' | 'fontWeight' | 'fontSize' | 'fontFamily' | 'fontStretch'>,
) {
  const width = hostedWidth(s.fontFamily, s.fontStretch)
  const step = width === 100 ? '' : `${WIDTHS.find(([, percent]) => percent >= width)![0]} `
  return `${s.italic ? 'italic ' : ''}${s.fontWeight} ${step}${s.fontSize}px ${fontStack(s.fontFamily)}`
}

/** The width a `cssFont` names, percent. */
export function fontWidth(font: string): number {
  const word = /([a-z-]+) [\d.]+px /.exec(font)?.[1]
  return WIDTHS.find(([keyword]) => keyword === word)?.[1] ?? 100
}

function transform(text: string, how: ResolvedRunStyle['textTransform']): string {
  if (how === 'uppercase') return text.toUpperCase()
  if (how === 'lowercase') return text.toLowerCase()
  if (how === 'capitalize') return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  return text
}

/** The height of the box's text as it draws (at its cached scale, with its insets). */
export function textHeight(el: TextElement, m: LineMeasurer): number {
  return textLayout(el, m).height
}

/**
 * The text's height at its width, its line count (each paragraph's own lines, not the
 * height divided by a line) and its natural width: the widest paragraph unwrapped, with
 * its indent and the insets (0 when the measurer cannot tell).
 */
export function textLayout(
  el: TextElement,
  m: LineMeasurer,
): { height: number; lines: number; width: number } {
  const f = fitted(el)
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const list = !!el.listStyle && el.listStyle !== 'none'
  const keepWords = keepsWords(el.text)
  let height = ins.t + ins.b
  let count = 0
  let natural = 0
  for (const p of textParagraphs(f)) {
    const runs = p.runs
      .filter((r) => r.text)
      .map((r) => {
        const s = resolveStyle(f, r)
        return {
          text: transform(r.text, s.textTransform),
          font: cssFont(s),
          size: s.fontSize,
          spacing: s.letterSpacing,
        }
      })
    const size = Math.max(f.fontSize, ...runs.map((r) => r.size))
    const indent = ((list ? 1 : 0) + (p.level ?? 0)) * INDENT_EM * f.fontSize
    const width = Math.max(1, el.width - ins.l - ins.r - indent)
    const fontRuns = runs.map((r) => ({
      text: r.text,
      font: r.font,
      letterSpacing: r.spacing * r.size,
      keepWords,
    }))
    const lines = !runs.length || el.wrap === false ? 1 : Math.max(1, m.lines(fontRuns, width))
    if (runs.length && m.width) natural = Math.max(natural, m.width(fontRuns) + indent)
    count += lines
    height += lines * size * f.lineHeight + (p.spaceBefore ?? 0) + (p.spaceAfter ?? 0)
  }
  return { height, lines: count, width: natural && natural + ins.l + ins.r }
}

/**
 * Whether every word fits the box's width on a line of its own: a word that does is never
 * broken inside (trial 2026-12-11, "Loaml|y"), so the box shrinks first. A browser may break
 * after a hyphen or slash that a letter follows, so such a compound's parts are its words.
 * Chinese and Japanese text breaks between characters and has no such words.
 */
export function wordsFit(el: TextElement, m: LineMeasurer): boolean {
  if (!m.width || el.wrap === false || el.vertical) return true
  const korean = keepsWords(el.text)
  const paragraphs = textParagraphs(el).flatMap((p) =>
    p.runs.flatMap((r) =>
      r.text
        .split(/\s+|(?<=[-/])(?=\p{L})/u)
        .filter((word) => word && (korean || !CJK_CHAR.test(word)))
        .map((word) => ({ ...p, runs: [{ ...r, text: word }] })),
    ),
  )
  return !paragraphs.length || textLayout({ ...el, paragraphs }, m).width <= el.width + 0.5
}

/**
 * The shrink step the box's text needs to fit `room` px with no word broken inside: null
 * when it fits at full size, else the largest step that fits (the smallest when none does).
 */
export function shrinkStep(
  el: TextElement,
  room: number,
  m: LineMeasurer,
): { fontScale: number; lnSpcReduction: number } | null {
  for (const [i, [fontScale, lnSpcReduction]] of SHRINK_STEPS.entries()) {
    const at: TextElement = { ...el, autofit: 'shrink', fontScale, lnSpcReduction }
    if (textHeight(at, m) <= room + 0.5 && wordsFit(at, m))
      return i === 0 ? null : { fontScale, lnSpcReduction }
  }
  const [fontScale, lnSpcReduction] = SHRINK_STEPS[SHRINK_STEPS.length - 1]!
  return { fontScale, lnSpcReduction }
}

/**
 * Fit a box again after its fonts changed (docs/spec/editors.md, Changing design items), from
 * its nominal sizes, never from the scale it had: the cached scale goes, then a box that
 * shrinks on overflow takes the step its text needs in its own height (none when it fits)
 * and a box that grows with its text takes the measured height. Width, `autofit` and
 * `autoHeight` never change, so the result depends only on the text, its fonts and the
 * box. Vertical and multi-column text is left to the canvas. Works on immer drafts.
 */
export function refitText(el: TextElement, m: LineMeasurer): void {
  delete el.fontScale
  delete el.lnSpcReduction
  if (el.vertical || (el.columns ?? 1) > 1) return
  if (el.autofit === 'shrink') {
    const step = shrinkStep(el, el.height, m)
    if (step) {
      el.fontScale = step.fontScale
      if (step.lnSpcReduction) el.lnSpcReduction = step.lnSpcReduction
    }
  } else if (el.autoHeight !== false) el.height = Math.ceil(textHeight(el, m))
}

const CJK = '\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af'
/** a CJK character, a word with the spaces after it, or spaces */
const PIECES = new RegExp(`[${CJK}]|[^\\s${CJK}]+\\s*|\\s+`, 'g')
/** the pieces of a text that breaks between words only */
export const WORD_PIECES = /\S+\s*|\s+/g
const CJK_CHAR = new RegExp(`[${CJK}]`)
const ARABIC = /[\u0600-\u06ff]/

/** families whose figures are far wider than the estimate, em of the widest one: a large
 *  figure would break */
export const WIDE_FIGURES: Record<string, number> = {
  'Press Start 2P': 1,
  Michroma: 1,
  Audiowide: 0.93,
  'Dela Gothic One': 0.92,
  'Rock Salt': 0.92,
  'Rammetto One': 0.91,
  Syncopate: 0.91,
  Chango: 0.9,
  Sofia: 0.86,
  Orbitron: 0.83,
  'Hachi Maru Pop': 0.82,
  'Bowlby One SC': 0.77,
  'Mochiy Pop One': 0.77,
  'BIZ UDPGothic': 0.76,
  'Yuji Mai': 0.76,
  'Black Ops One': 0.75,
  'Martian Mono': 0.7,
}

function estimatedAdvance(r: FontRun): (ch: string) => number {
  const size = Number(/([\d.]+)px/.exec(r.font)?.[1] ?? 16)
  const other = (0.6 * fontWidth(r.font)) / 100
  const family = /px ['"]?([^'",]+)/.exec(r.font)?.[1] ?? ''
  const figure = Math.max(other, WIDE_FIGURES[family] ?? 0)
  return (ch) =>
    (CJK_CHAR.test(ch) ? 1 : ARABIC.test(ch) ? 0.5 : /\d/.test(ch) ? figure : other) * size +
    r.letterSpacing
}

/**
 * Lines estimated from per-script average advances (CJK full width, Arabic half, other
 * scripts 0.6 em at the font's width), wrapping between words (CJK between characters), for where there is
 * no canvas to measure with: the CLI (docs/spec/ai.md, Outside agents).
 */
export const estimateMeasurer: LineMeasurer = {
  width(runs) {
    let widest = 0
    let x = 0
    for (const r of runs) {
      const advance = estimatedAdvance(r)
      for (const ch of r.text) {
        if (ch === '\n') {
          widest = Math.max(widest, x)
          x = 0
        } else x += advance(ch)
      }
    }
    return Math.max(widest, x)
  },
  lines(runs, maxWidth) {
    let lines = 1
    let x = 0
    for (const r of runs) {
      const advance = estimatedAdvance(r)
      for (const piece of r.text.match(r.keepWords ? WORD_PIECES : PIECES) ?? []) {
        let width = 0
        for (const ch of piece) width += advance(ch)
        // trailing spaces may hang past the edge
        const ink = width - (piece.length - piece.trimEnd().length) * advance(' ')
        if (x > 0 && x + ink > maxWidth + 0.01) {
          lines++
          x = 0
        }
        x += width
      }
    }
    return lines
  },
}
