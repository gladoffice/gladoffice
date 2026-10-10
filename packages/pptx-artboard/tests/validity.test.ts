// SPDX-License-Identifier: Apache-2.0
// Every part the new Slides writes passes the OOXML schemas (tools/ooxml-validate).
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createLine,
  createShape,
  createText,
  type ArtboardDocument,
} from '@gladoffice/artboard/model'
import { exportPptx, savePptx } from '../src/index'

describe('schema validity', () => {
  it('a deck with connectors, ink, guides, custom shows, a default shape, Morph and paragraph builds validates', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    if (!xmllintAvailable()) return
    const doc: ArtboardDocument = createDocument({ width: 1920, height: 1080, name: 'All' })
    const second = structuredClone(doc.pages[0]!)
    second.id = 'p2'
    doc.pages.push(second)
    const a = createShape({ id: 'a', x: 100, y: 100, width: 200, height: 100 })
    const b = createShape({ id: 'b', x: 900, y: 600, width: 200, height: 100, name: 'Box' })
    doc.pages[0]!.elements.push(
      a,
      b,
      createLine({
        x: 300,
        y: 150,
        width: 600,
        height: 500,
        endCap: 'arrow',
        connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
      }),
      createShape({
        shapeId: 'rect',
        ink: true,
        name: 'Highlighter',
        x: 100,
        y: 800,
        width: 300,
        height: 40,
        path: 'M0 0L100 100',
        fill: 'none',
        stroke: '#ffff00',
        strokeWidth: 24,
        strokeCap: 'round',
        opacity: 0.45,
      }),
      createText({
        text: 'One\nTwo',
        animation: { effect: 'fade', trigger: 'click', duration: 500, delay: 0, byParagraph: true },
      } as Parameters<typeof createText>[0]),
    )
    second.elements.push(
      createShape({ id: 'b2', x: 500, y: 300, width: 200, height: 100, name: 'Box' }),
    )
    second.transition = { effect: 'morph', duration: 700 } as typeof second.transition
    doc.guides = [
      { orient: 'v', pos: 960 },
      { orient: 'h', pos: 540 },
    ]
    doc.customShows = [{ id: 'c1', name: 'Short', pages: [second.id] }]
    doc.defaultShape = { fill: '#4472c4', stroke: '#1f3864', strokeWidth: 2 }
    const { bytes } = await exportPptx(doc)
    expect(await validatePptx(bytes)).toEqual([])
  })
})
