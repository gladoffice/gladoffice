// SPDX-License-Identifier: Apache-2.0
// The drawings inside a group that scales as one picture (flow.ts): each gets a viewBox, so that
// it scales with its box.
import type { CanvasElement } from '../../types'

export function scaleSvgs(node: Element, children: CanvasElement[]) {
  // a table's borders are lines in its px over the whole table
  const visit = (els: CanvasElement[]) => {
    for (const el of els)
      if (el.type === 'group') visit(el.children)
      else if (el.type === 'table')
        for (const svg of Array.from(node.querySelectorAll('[data-table] > svg')))
          if (svg.closest('[data-el-id]')?.getAttribute('data-el-id') === el.id)
            svg.setAttribute('viewBox', `0 0 ${el.width} ${el.height}`)
  }
  visit(children)
  // lines and connectors are drawn in px of their own size
  for (const svg of Array.from(node.querySelectorAll('svg:not([viewBox])'))) {
    const w = parseFloat(svg.getAttribute('width') ?? '')
    const h = parseFloat(svg.getAttribute('height') ?? '')
    if (!(w > 0 && h > 0)) continue
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    svg.setAttribute('width', '100%')
    svg.setAttribute('height', '100%')
  }
}
