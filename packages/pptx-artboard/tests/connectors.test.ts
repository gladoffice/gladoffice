// SPDX-License-Identifier: Apache-2.0
// Connectors (docs/spec/parity/slides-replacement.md, rows 82 and 178).
import { describe, expect, it } from 'vitest'
import {
  connectorEnds,
  createDocument,
  createLine,
  createShape,
  type GroupElement,
  type LineElement,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { elementSpid, openPptx, type GroupElement as PptxGroup } from '@gladoffice/pptx-engine'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import { EMU_PER_PX } from '../src/units'

/** a deck with shapes a and b and an elbow connector glued from a to b, as opened again */
async function glued() {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Glued' })
  doc.pages[0]!.elements.push(
    createShape({ id: 'a', x: 100, y: 100, width: 200, height: 100, fill: '#f00' }),
    createShape({ id: 'b', x: 900, y: 600, width: 200, height: 100, fill: '#0f0' }),
    createLine({
      x: 300,
      y: 150,
      width: 600,
      height: 500,
      connector: { kind: 'elbow', start: { id: 'a', site: 3 }, end: { id: 'b', site: 1 } },
    }),
  )
  const { bytes } = await exportPptx(doc)
  const opened = await importPptx(bytes)
  const base: PptxBase = { bytes, source: opened.source, snapshot: structuredClone(opened.doc) }
  const els = opened.doc.pages[0]!.elements
  const [a, b] = els.filter((e) => e.type === 'shape')
  const line = els.find((e): e is LineElement => e.type === 'line')!
  return { doc: opened.doc, base, a: a!, b: b!, line }
}

/** the connector's stCxn/endCxn on the saved slide, by the shapes they name (A is at x 100,
 * B at x 900) */
async function connection(bytes: Uint8Array) {
  const slide = (await openPptx(bytes)).deck.slides[0]!
  const name = (ref?: { id: number; idx: number }) => {
    const target = ref && slide.elements.find((e) => elementSpid(e) === ref.id)
    const x = target && Math.round(target.transform.offset.x / EMU_PER_PX)
    const shape = x === 100 ? 'A' : x === 900 ? 'B' : `x ${x}`
    return target ? `${shape}:${ref!.idx}` : ref ? `missing ${ref.id}` : undefined
  }
  const c = slide.elements.find((e) => e.connection)?.connection
  return { start: name(c?.start), end: name(c?.end) }
}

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

  it('a line between two points keeps its ends through PowerPoint', async () => {
    // up and to the right, as design ops x1, y1, x2, y2 write it (agent-editors.md, Fields)
    const doc = createDocument({ width: 1920, height: 1080, name: 'Ray' })
    const ray = createLine({
      x: 1400,
      y: 100,
      width: 400,
      height: 300,
      connector: { kind: 'straight', flipV: true },
    })
    doc.pages[0]!.elements.push(ray)
    const back = (await importPptx((await exportPptx(doc)).bytes)).doc.pages[0]!.elements[0]!
    // an unglued straight connector opens as a plain line turned between the same ends
    const a = (back.rotation * Math.PI) / 180
    const [cx, cy] = [back.x + back.width / 2, back.y + back.height / 2]
    const [dx, dy] = [(Math.cos(a) * back.width) / 2, (Math.sin(a) * back.width) / 2]
    expect(round({ x: cx - dx, y: cy - dy })).toEqual({ x: 1400, y: 400 })
    expect(round({ x: cx + dx, y: cy + dy })).toEqual({ x: 1800, y: 100 })
  })

  describe('saving onto the original keeps the glue', () => {
    it('when only the connector changed', async () => {
      const { doc, base, line } = await glued()
      line.stroke = '#0000ff'
      const { bytes } = await savePptxOnto(doc, base)
      const back = (await importPptx(bytes)).doc.pages[0]!.elements
      const saved = back.find((e): e is LineElement => e.type === 'line')!
      expect(saved.stroke).toBe('#0000ff')
      const [sa, sb] = back.filter((e) => e.type === 'shape')
      expect(saved.connector?.start).toEqual({ id: sa!.id, site: 3 })
      expect(saved.connector?.end).toEqual({ id: sb!.id, site: 1 })
      expect(await connection(bytes)).toEqual({ start: 'A:3', end: 'B:1' })
    })

    it('when only a shape it is glued to changed', async () => {
      const { doc, base, b } = await glued()
      ;(b as ShapeElement).fill = '#0000ff'
      const { bytes } = await savePptxOnto(doc, base)
      const back = (await importPptx(bytes)).doc.pages[0]!.elements
      const saved = back.find((e): e is LineElement => e.type === 'line')!
      const [sa, sb] = back.filter((e): e is ShapeElement => e.type === 'shape')
      expect(sb!.fill).toBe('#0000ff')
      expect(saved.connector?.start).toEqual({ id: sa!.id, site: 3 })
      expect(saved.connector?.end).toEqual({ id: sb!.id, site: 1 })
      expect(await connection(bytes)).toEqual({ start: 'A:3', end: 'B:1' })
    })

    it('when the connector and both shapes changed', async () => {
      const { doc, base, a, b, line } = await glued()
      ;(a as ShapeElement).fill = '#0000ff'
      ;(b as ShapeElement).fill = '#0000ff'
      line.stroke = '#0000ff'
      const { bytes } = await savePptxOnto(doc, base)
      const { validatePptx, xmllintAvailable } =
        await import('../../../tools/ooxml-validate/validate-pptx.mjs')
      if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
      expect(await connection(bytes)).toEqual({ start: 'A:3', end: 'B:1' })
    })

    it('a glue the import left out follows a replaced shape, and goes with a removed one', async () => {
      // PowerPoint's sites differ from ours on some shapes: such an end stays unglued in the
      // document, and only the file's glue says where it goes
      const { doc, base, a, b, line } = await glued()
      for (const l of [line, base.snapshot.pages[0]!.elements.find((e) => e.id === line.id)])
        (l as LineElement).connector = { kind: 'elbow' }
      ;(a as ShapeElement).fill = '#0000ff'
      doc.pages[0]!.elements = doc.pages[0]!.elements.filter((e) => e.id !== b.id)
      const { bytes } = await savePptxOnto(doc, base)
      expect(await connection(bytes)).toEqual({ start: 'A:3', end: undefined })
    })

    it('inside a group, when a shape it is glued to changed', async () => {
      const exported = await glued()
      // the same three in a group, as PowerPoint groups them
      const zip = unzipSync(exported.base.bytes)
      const path = 'ppt/slides/slide1.xml'
      const xml = strFromU8(zip[path]!)
      const [cx, cy] = [1920 * EMU_PER_PX, 1080 * EMU_PER_PX]
      const box = `<a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/>`
      const first = xml.indexOf('<p:sp>')
      const last = xml.lastIndexOf('</p:cxnSp>') + '</p:cxnSp>'.length
      zip[path] = strToU8(
        xml.slice(0, first) +
          '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="100" name="Group"/><p:cNvGrpSpPr/><p:nvPr/>' +
          `</p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box}${box.replace('off', 'chOff').replace('ext', 'chExt')}` +
          `</a:xfrm></p:grpSpPr>${xml.slice(first, last)}</p:grpSp>` +
          xml.slice(last),
      )
      const bytes = zipSync(zip)
      const { doc, source } = await importPptx(bytes)
      const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
      const group = doc.pages[0]!.elements[0] as GroupElement
      expect(group.children.map((c) => c.type)).toEqual(['shape', 'shape', 'line'])
      ;(group.children[1] as ShapeElement).fill = '#0000ff'
      const saved = (await savePptxOnto(doc, base)).bytes
      const { validatePptx, xmllintAvailable } =
        await import('../../../tools/ooxml-validate/validate-pptx.mjs')
      if (xmllintAvailable()) expect(await validatePptx(saved)).toEqual([])
      const live = (await openPptx(saved)).deck.slides[0]!.elements[0] as PptxGroup
      const [a, b, line] = live.children
      const back = (await importPptx(saved)).doc.pages[0]!.elements[0] as GroupElement
      expect((back.children[1] as ShapeElement).fill).toBe('#0000ff')
      expect(line!.connection).toEqual({
        start: { id: Number(a!.nvId), idx: 3 },
        end: { id: Number(b!.nvId), idx: 1 },
      })
    })
  })
})
