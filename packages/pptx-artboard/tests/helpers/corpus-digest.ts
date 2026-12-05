// SPDX-License-Identifier: Apache-2.0
// What a slide holds, positions aside: shared by the corpus sweep (tests/corpus.test.ts)
// and the round-trip harness (tools/roundtrip).
import type { CanvasElement, Page } from '@gladoffice/artboard/model'

/**
 * A slide's elements in order with their text. Groups are flattened (a shape with text
 * saves as two shapes, decision 6, and a moved group as its members), and a field box
 * counts as its field (a date box shows today's date).
 */
export function digest(page: Page): string {
  const walk = (el: CanvasElement): string[] => {
    if (el.type === 'group') return el.children.flatMap(walk)
    if (el.type === 'table')
      return [`table[${el.rows.map((r) => r.cells.map((c) => c.text).join('|')).join('/')}]`]
    if (el.type === 'text') return [el.field ? `field[${el.field}]` : `text[${el.text}]`]
    return [el.type]
  }
  return page.elements.flatMap(walk).join(';')
}
