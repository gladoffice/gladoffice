// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { importPptx } from '../../../../pptx-artboard/src/index'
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

it('PowerPoint table details draw on the canvas and in SVG', async () => {
  const { doc } = await importPptx(
    new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../../../../../fixtures/slides/04-tables.pptx')),
    ),
  )
  const table = doc.pages[2]!.elements.find((e) => e.type === 'table')!
  const host = document.body.appendChild(document.createElement('div'))
  const app = mount(ElementNode, { target: host, props: { el: table } })
  flushSync()
  try {
    expect(host.querySelector<HTMLElement>('[data-cell="2:2"]')!.style.background).toContain(
      'linear-gradient(90deg',
    )
    for (const root of [
      host,
      new DOMParser().parseFromString(pageToSvg(doc, 2), 'image/svg+xml'),
    ]) {
      const lines = [...root.querySelectorAll('line')]
      expect(
        lines.filter((l) => l.getAttribute('stroke-dasharray') === '8 6').length,
      ).toBeGreaterThan(20)
      const diagonal = lines.find((l) => l.getAttribute('stroke') === '#1b2430')!
      expect(diagonal).toBeTruthy()
      expect(Number(diagonal.getAttribute('x2')) - Number(diagonal.getAttribute('x1'))).toBeCloseTo(
        528,
        0,
      )
      expect(Number(diagonal.getAttribute('y2')) - Number(diagonal.getAttribute('y1'))).toBeCloseTo(
        216,
        0,
      )
      expect(diagonal.getAttribute('stroke-width')).toBe('3')
    }
    const svg = new DOMParser().parseFromString(pageToSvg(doc, 2), 'image/svg+xml')
    const gradient = [...svg.querySelectorAll('linearGradient')].find(
      (g) => g.querySelector('stop')?.getAttribute('stop-color') === '#fff3c4',
    )!
    expect(gradient.getAttribute('x1')).toBe('0%')
    expect(gradient.getAttribute('x2')).toBe('100%')
    expect(gradient.lastElementChild?.getAttribute('stop-color')).toBe('#e07a1f')
  } finally {
    await unmount(app)
    host.remove()
  }
})
