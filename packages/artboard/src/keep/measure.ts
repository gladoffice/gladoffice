// SPDX-License-Identifier: Apache-2.0
// Measuring text in the browser for Keeping content (docs/spec/template-semantics.md, Text
// fit): the faces the text draws with, then Pretext. Kept apart from the pure modules so
// the CLI bundle does not take them.
import { resolveStyle, textFamilies, textParagraphs } from '../text/runs'
import type { CanvasElement, Page, TextElement } from '../types'
import type { KeepResult } from './apply'
import { cssFont, type LineMeasurer } from './fit'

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
      const wordBreak = runs[0]?.keepWords ? 'keep-all' : 'normal'
      const prepared = prepareRichInline(items, { whiteSpace: 'pre-wrap', wordBreak })
      return measureRichInlineStats(prepared, maxWidth).lineCount
    },
    width(runs) {
      const items = runs.map((r) => ({
        text: r.text,
        font: r.font,
        ...(r.letterSpacing ? { letterSpacing: r.letterSpacing } : {}),
      }))
      return measureRichInlineStats(prepareRichInline(items, { whiteSpace: 'pre-wrap' }), 1e7)
        .maxLineWidth
    },
  }
  measurer.lines([{ text: 'x', font: '16px sans-serif', letterSpacing: 0 }], 100)
  return measurer
}

/**
 * Load the faces the pages' text draws with, for the text it draws, so the canvas
 * measures the real font and not a fallback.
 */
export async function loadTextFonts(pages: Pick<Page, 'elements'>[]): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  const { ensureFont, textFallbacks } = await import('../fonts/loader')
  const wanted = new Map<string, string>()
  for (const page of pages)
    for (const el of texts(page.elements))
      for (const p of textParagraphs(el))
        for (const r of p.runs) {
          const s = resolveStyle(el, r)
          const font = cssFont({ ...s, fontSize: 16 })
          wanted.set(font, (wanted.get(font) ?? '') + r.text)
        }
  const families = new Set(
    pages.flatMap((p) =>
      texts(p.elements).flatMap((el) => [...textFamilies(el), ...textFallbacks(el)]),
    ),
  )
  await Promise.all([...families].map((f) => ensureFont(f).catch(() => undefined)))
  await Promise.all(
    [...wanted].map(([font, text]) => document.fonts.load(font, text || undefined).catch(() => [])),
  )
}

/**
 * Keeping content with measured text: a first pass gives the pages whose fonts load,
 * then `run` again with Pretext (without it where there is no canvas; the canvas's own
 * shrink fits the text). `run` answers null when the change no longer applies.
 */
export async function keepFitted<R extends KeepResult>(
  run: (measurer?: LineMeasurer) => R | null,
): Promise<R | null> {
  const draft = run()
  if (!draft) return null
  await loadTextFonts(draft.pages)
  const measurer = await pretextMeasurer().catch(() => undefined)
  return run(measurer)
}
