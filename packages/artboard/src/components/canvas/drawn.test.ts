// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Drawn and compound lines on the canvas (docs/spec/editors.md, Drawn and compound lines).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it } from 'vitest'
import { pageToSvg } from '../../export/svg'
import { createDocument, createLine, createShape } from '../../utils/factory'
import PageRenderer from './PageRenderer.svelte'

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
})

function drawnDoc() {
  const doc = createDocument({ width: 600, height: 400 })
  doc.pages[0]!.elements.push(
    createShape({
      id: 's',
      shapeId: 'circle',
      stroke: '#aa0000',
      strokeWidth: 8,
      strokeKind: 'crayon',
    }),
    createLine({ id: 'l', y: 300, stroke: '#00aa00', strokeWidth: 5, strokeKind: 'yarn' }),
    createLine({ id: 'c', y: 340, strokeWidth: 6, strokeCompound: 'dbl' }),
    createLine({
      id: 'k',
      y: 20,
      width: 200,
      height: 60,
      stroke: '#0000aa',
      strokeWidth: 4,
      strokeKind: 'hand-drawn',
      connector: { kind: 'curved' },
    }),
  )
  return doc
}

function render(doc: ReturnType<typeof drawnDoc>): HTMLElement {
  const host = document.body.appendChild(document.createElement('div'))
  apps.push(
    mount(PageRenderer, { target: host, props: { page: doc.pages[0]!, width: 600, height: 400 } }),
  )
  flushSync()
  return host
}

const pieces = (root: ParentNode, id: string) =>
  [...root.querySelectorAll(`[data-el-id="${id}"] g[fill] > path`)].map((p) => p.getAttribute('d'))

it('the canvas draws the same drawn pieces as the SVG export', () => {
  const doc = drawnDoc()
  const host = render(doc)
  const svg = new DOMParser().parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
  for (const id of ['s', 'l', 'k']) {
    expect(pieces(host, id).length, id).toBeGreaterThan(0)
    expect(pieces(host, id), id).toEqual(pieces(svg, id))
  }
  // the shape keeps its fill without the plain outline; crayon is translucent
  const shape = host.querySelector('[data-el-id="s"]')!
  expect(shape.querySelector('path')!.getAttribute('stroke')).toBe('none')
  expect(shape.querySelector('[data-drawn="crayon"] > g')!.getAttribute('opacity')).toBe('0.85')
  expect(host.querySelector('[data-el-id="l"] line')).toBeNull()
})

it('compound lines draw as bands on the canvas', () => {
  const host = render(drawnDoc())
  const line = host.querySelector('[data-el-id="c"] line[data-compound="dbl"]')!
  const id = line.getAttribute('mask')!.slice(5, -1)
  const bands = host.querySelector(`mask[id="${id}"]`)!
  expect([...bands.querySelectorAll('line')].map((b) => b.getAttribute('stroke-width'))).toEqual([
    '6',
    '2',
  ])
})
