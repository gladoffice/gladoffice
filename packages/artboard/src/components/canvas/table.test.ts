// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte'
import { describe, expect, it } from 'vitest'
import { pageToSvg } from '../../export/svg'
import { createDocument } from '../../utils/factory'
import { createTable, mergeCells } from '../../utils/table'
import ElementNode from './ElementNode.svelte'

const sample = () => {
  const t = createTable({ rows: 2, cols: 2, x: 0, y: 0, width: 400, height: 200 })
  t.rows[0]!.cells[0]!.text = 'Name'
  t.rows[0]!.cells[0]!.fill = '#ffcc00'
  t.rows[1]!.cells[1]!.text = 'Value'
  t.rows[1]!.cells[1]!.borders = { bottom: { color: '#ff0000', width: 4 } }
  return t
}

describe('a table draws its cells with their text, fills and borders', () => {
  it('on the canvas', () => {
    const host = document.body.appendChild(document.createElement('div'))
    const t = sample()
    mergeCells(t, 0, 0, 'right')
    const app = mount(ElementNode, { target: host, props: { el: t } })
    flushSync()
    const cells = host.querySelectorAll<HTMLElement>('[data-cell]')
    // the merged first row is one cell
    expect([...cells].map((c) => c.dataset.cell)).toEqual(['0:0', '1:0', '1:1'])
    expect(cells[0]!.style.width).toBe('400px')
    expect(cells[0]!.style.background).toMatch(/255, 204, 0|#ffcc00/)
    expect(cells[0]!.textContent).toContain('Name')
    expect(cells[2]!.textContent).toContain('Value')
    void unmount(app)
    host.remove()
  })

  it('in the svg export', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0].elements.push(sample())
    const svg = new DOMParser().parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
    expect(
      [...svg.querySelectorAll('rect')].some((r) => r.getAttribute('fill') === '#ffcc00'),
    ).toBe(true)
    expect(
      [...svg.querySelectorAll('line')].some((l) => l.getAttribute('stroke') === '#ff0000'),
    ).toBe(true)
    expect([...svg.querySelectorAll('tspan')].map((t) => t.textContent)).toEqual(['Name', 'Value'])
  })
})
