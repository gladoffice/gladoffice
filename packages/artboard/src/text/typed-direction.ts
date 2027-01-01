// SPDX-License-Identifier: Apache-2.0
// A typed paragraph's direction (docs/spec/editors/design-slides-more.md, Direction).
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import type { TextElement, TextParagraph } from '../types'
import { directed } from './runs'

/** the box's plain text, a line per paragraph */
export const linesOf = (paragraphs: TextParagraph[]): string =>
  paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')

/** a right-to-left paragraph, by its letters too */
const isRtl = (p: TextParagraph) => !!p.rtl && firstStrongDir(linesOf([p])) === 'rtl'

/** the paragraphs as if typed one after the other: each begins in the direction of the one above */
export function typedOut(
  paragraphs: TextParagraph[],
  box: Pick<TextElement, 'align'>,
): TextParagraph[] {
  const out: TextParagraph[] = []
  for (const p of paragraphs) {
    const before = out.length ? `${linesOf(out)}\n` : ''
    out.push(directed(p, !!out.at(-1)?.rtl, box))
    turnTyped(before, out, box)
  }
  return out
}

/**
 * Gives each paragraph whose letters all came since `before` (the box's text until then) the
 * direction of its first one, but none beside a right-to-left one turns left to right. True
 * when a paragraph turned.
 */
export function turnTyped(
  before: string,
  paragraphs: TextParagraph[],
  box: Pick<TextElement, 'align'>,
): boolean {
  const text = linesOf(paragraphs)
  const shorter = Math.min(before.length, text.length)
  let start = 0
  while (start < shorter && before[start] === text[start]) start++
  let end = 0
  while (end < shorter - start && before.at(-1 - end) === text.at(-1 - end)) end++
  let at = 0
  let turned = false
  for (const [i, p] of paragraphs.entries()) {
    const line = linesOf([p])
    const from = Math.max(0, text.length - end - at)
    const kept = line.slice(0, Math.max(0, start - at)) + line.slice(from)
    at += line.length + 1
    const dir = firstStrongDir(line)
    if (!dir || firstStrongDir(kept) || (dir === 'rtl') === !!p.rtl) continue
    // a Latin word often starts a line of an Arabic or Hebrew text
    if (dir === 'ltr' && paragraphs.some(isRtl)) continue
    paragraphs[i] = directed(p, dir === 'rtl', box)
    turned = true
  }
  return turned
}
