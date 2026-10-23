// SPDX-License-Identifier: Apache-2.0
// The stored desktop geometry of auto layout agrees with the layout engine
// (docs/spec/auto-layout.md, Template validator: `layout-geometry`).
import type { CanvasElement, Page } from '../types'
import { resolveLayout, type MeasureText } from './resolve'

/** elements whose stored box differs from the resolved desktop layout by more than `tol` px */
export function layoutGeometryProblems(page: Page, width: number, measure: MeasureText, tol = 1): string[] {
  if (!page.autoLayout) return []
  const { boxes } = resolveLayout(page, width, measure, { designWidth: width })
  const out: string[] = []
  const visit = (els: CanvasElement[], ox: number, oy: number) => {
    for (const el of els) {
      const b = boxes.get(el.id)
      const x = el.x + ox
      const y = el.y + oy
      if (b && !b.hidden) {
        const d = Math.max(Math.abs(b.x - x), Math.abs(b.y - y), Math.abs(b.width - el.width), Math.abs(b.height - el.height))
        if (d > tol) out.push(`${el.id}: stored box is ${Math.round(d)} px from the resolved layout`)
      }
      if (el.type === 'group') visit(el.children, x, y)
    }
  }
  visit(page.elements, 0, 0)
  return out
}
