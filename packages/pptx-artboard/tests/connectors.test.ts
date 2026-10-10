// SPDX-License-Identifier: Apache-2.0
// Connectors (docs/spec/parity/slides-replacement.md, rows 82 and 178).
import { describe, expect, it } from 'vitest'
import {
  connectorEnds,
  createDocument,
  createLine,
  createShape,
  type LineElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

const round = (p: { x: number; y: number }) => ({ x: Math.round(p.x), y: Math.round(p.y) })

describe('connectors', () => {
  it('an elbow connector glued to two shapes keeps its kind, ends, arrow and glue through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Connectors' })
    const a = createShape({ id: 'a', x: 100, y: 100, width: 200, height: 100 })
    const b = createShape({ id: 'b', x: 900, y: 600, width: 200, height: 100 })
    // from a's right side (site 3) to b's left side (site 1)
    const elbow = createLine({
      x: 300,
      y: 150,
      width: 600,
      height: 500,
      endCap: 'arrow',
      connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    })
    doc.pages[0]!.elements.push(a, b, elbow)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements
    const line = back.find((e): e is LineElement => e.type === 'line')!
    expect(line.connector?.kind).toBe('elbow')
    expect(line.endCap).toBe('arrow')
    expect(round(connectorEnds(line).start)).toEqual({ x: 300, y: 150 })
    expect(round(connectorEnds(line).end)).toEqual({ x: 900, y: 650 })
    const [sa, sb] = back.filter((e) => e.type === 'shape')
    expect(line.connector?.start).toEqual({ id: sa!.id, site: 3 })
    expect(line.connector?.end).toEqual({ id: sb!.id, site: 1 })
  })

  it('flipped and vertical connectors keep where their ends are', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Flips' })
    const cases: LineElement[] = [
      createLine({
        x: 100,
        y: 100,
        width: 400,
        height: 200,
        connector: { kind: 'curved', flipH: true },
      }),
      createLine({
        x: 600,
        y: 100,
        width: 300,
        height: 400,
        connector: { kind: 'elbow', vertical: true },
      }),
      createLine({
        x: 1000,
        y: 100,
        width: 300,
        height: 400,
        connector: { kind: 'elbow', vertical: true, flipH: true, flipV: true },
      }),
    ]
    doc.pages[0]!.elements.push(...cases)
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as LineElement[]
    back.forEach((line, i) => {
      expect(line.connector).toMatchObject({
        kind: cases[i]!.connector!.kind,
        ...(cases[i]!.connector!.vertical ? { vertical: true } : {}),
      })
      expect(round(connectorEnds(line).start)).toEqual(round(connectorEnds(cases[i]!).start))
      expect(round(connectorEnds(line).end)).toEqual(round(connectorEnds(cases[i]!).end))
    })
  })
})
