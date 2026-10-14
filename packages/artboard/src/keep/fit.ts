// SPDX-License-Identifier: Apache-2.0
// Text that does not fit shrinks (docs/spec/template-semantics.md, Keeping content): the
// largest of PowerPoint's shrink steps whose height fits, measured before the page is
// drawn. The measurer is injected: Pretext in the browser, a fixed one in unit tests.
import { SHRINK_STEPS, fitted } from '../text/autofit'
import { resolveStyle, textFamilies, textParagraphs, type ResolvedRunStyle } from '../text/runs'
import type { CanvasElement, Page, TextElement } from '../types'

/** a run as a canvas measures it */
export interface FontRun {
  text: string
  /** CSS font shorthand */
  font: string
  /** px */
  letterSpacing: number
}

export interface LineMeasurer {
  /** the lines one paragraph takes at this width */
  lines(runs: FontRun[], maxWidth: number): number
}

/** a list's marker column and each level's indent, em (text/dom.ts, canvas/bridge.ts) */
const INDENT_EM = 1.4

export function cssFont(
  s: Pick<ResolvedRunStyle, 'italic' | 'fontWeight' | 'fontSize' | 'fontFamily'>,
) {
  return `${s.italic ? 'italic ' : ''}${s.fontWeight} ${s.fontSize}px ${JSON.stringify(s.fontFamily)}`
}

function transform(text: string, how: ResolvedRunStyle['textTransform']): string {
  if (how === 'uppercase') return text.toUpperCase()
  if (how === 'lowercase') return text.toLowerCase()
  if (how === 'capitalize') return text.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  return text
}

/** The height of the box's text as it draws (at its cached scale, with its insets). */
export function textHeight(el: TextElement, m: LineMeasurer): number {
  const f = fitted(el)
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const list = !!el.listStyle && el.listStyle !== 'none'
  let height = ins.t + ins.b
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
    const lines =
      !runs.length || el.wrap === false
        ? 1
        : Math.max(
            1,
            m.lines(
              runs.map((r) => ({ text: r.text, font: r.font, letterSpacing: r.spacing * r.size })),
              width,
            ),
          )
    height += lines * size * f.lineHeight + (p.spaceBefore ?? 0) + (p.spaceAfter ?? 0)
  }
  return height
}

/**
 * The shrink step the box's text needs to fit `room` px: null when it fits at full size,
 * else the largest step that fits (the smallest when none does).
 */
export function shrinkStep(
  el: TextElement,
  room: number,
  m: LineMeasurer,
): { fontScale: number; lnSpcReduction: number } | null {
  for (const [i, [fontScale, lnSpcReduction]] of SHRINK_STEPS.entries()) {
    const at: TextElement = { ...el, autofit: 'shrink', fontScale, lnSpcReduction }
    if (textHeight(at, m) <= room + 0.5) return i === 0 ? null : { fontScale, lnSpcReduction }
  }
  const [fontScale, lnSpcReduction] = SHRINK_STEPS[SHRINK_STEPS.length - 1]!
  return { fontScale, lnSpcReduction }
}

function texts(els: CanvasElement[], out: TextElement[] = []): TextElement[] {
  for (const el of els) {
    if (el.type === 'text') out.push(el)
    else if (el.type === 'group') texts(el.children, out)
  }
  return out
}

/**
 * Pretext, loaded on first use (it stays out of the editor's first download). Throws
 * where there is no canvas to measure with.
 */
export async function pretextMeasurer(): Promise<LineMeasurer> {
  const { prepareRichInline, measureRichInlineStats } =
    await import('@chenglou/pretext/rich-inline')
  const measurer: LineMeasurer = {
    lines(runs, maxWidth) {
      const items = runs.map((r) => ({
        text: r.text,
        font: r.font,
        ...(r.letterSpacing ? { letterSpacing: r.letterSpacing } : {}),
      }))
      return measureRichInlineStats(prepareRichInline(items, { whiteSpace: 'pre-wrap' }), maxWidth)
        .lineCount
    },
  }
  measurer.lines([{ text: 'x', font: '16px sans-serif', letterSpacing: 0 }], 100)
  return measurer
}

/**
 * Load the faces the pages' text draws with, for the text it draws, so the canvas
 * measures the real font and not a fallback.
 */
export async function loadTextFonts(pages: Page[]): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  const { ensureFont } = await import('../fonts/loader')
  const wanted = new Map<string, string>()
  for (const page of pages)
    for (const el of texts(page.elements))
      for (const p of textParagraphs(el))
        for (const r of p.runs) {
          const s = resolveStyle(el, r)
          const font = cssFont({ ...s, fontSize: 16 })
          wanted.set(font, (wanted.get(font) ?? '') + r.text)
        }
  const families = new Set(pages.flatMap((p) => texts(p.elements).flatMap(textFamilies)))
  await Promise.all([...families].map((f) => ensureFont(f).catch(() => undefined)))
  await Promise.all(
    [...wanted].map(([font, text]) => document.fonts.load(font, text || undefined).catch(() => [])),
  )
}
