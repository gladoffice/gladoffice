// SPDX-License-Identifier: Apache-2.0
// A typed paragraph's direction (docs/spec/editors/design-slides-more.md, Direction).
import { firstStrongDir } from '@gladoffice/i18n/direction'
import type { TextParagraph } from '../types'

/** the box's plain text, a line per paragraph */
export const linesOf = (paragraphs: TextParagraph[]): string =>
  paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')

/**
 * Gives each paragraph whose letters all came since `before` (the box's text until then) the
 * direction of its first one. True when a paragraph turned.
 */
export function turnTyped(before: string, paragraphs: TextParagraph[]): boolean {
  const text = linesOf(paragraphs)
  const shorter = Math.min(before.length, text.length)
  let start = 0
  while (start < shorter && before[start] === text[start]) start++
  let end = 0
  while (end < shorter - start && before.at(-1 - end) === text.at(-1 - end)) end++
  let at = 0
  let turned = false
  for (const p of paragraphs) {
    const line = linesOf([p])
    const from = Math.max(0, text.length - end - at)
    const kept = line.slice(0, Math.max(0, start - at)) + line.slice(from)
    at += line.length + 1
    const dir = firstStrongDir(line)
    if (!dir || firstStrongDir(kept) || (dir === 'rtl') === !!p.rtl) continue
    if (dir === 'rtl') p.rtl = true
    else delete p.rtl
    turned = true
  }
  return turned
}
