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
import {
  appendRawElements,
  copySlide,
  pasteSlide,
  elementSpid,
  openPptx,
  savePptx,
  type GroupElement as PptxGroup,
} from '@gladoffice/pptx-engine'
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

    it('when the shapes and the connector were grouped in the editor', async () => {
      const { doc, base, a, b, line } = await glued()
      // the editor's Group: the members move into a group, placed relative to its box
      const members = [a, b, line]
      const [x, y] = [100, 100]
      const group: GroupElement = {
        id: 'grp',
        type: 'group',
        x,
        y,
        width: 1000,
        height: 600,
        rotation: 0,
        opacity: 1,
        children: members.map((m) => ({ ...m, x: m.x - x, y: m.y - y })),
      }
      doc.pages[0]!.elements = [group]
      const { bytes } = await savePptxOnto(doc, base)
      const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
      const ids = new Set([...slide.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]))
      const st = /<a:stCxn id="(\d+)" idx="3"\/>/.exec(slide)
      const end = /<a:endCxn id="(\d+)" idx="1"\/>/.exec(slide)
      expect(st && ids.has(st[1])).toBe(true)
      expect(end && ids.has(end[1])).toBe(true)
    })

    it('when only one end shape was grouped with the connector', async () => {
      const { doc, base, a, line } = await glued()
      const [x, y] = [100, 100]
      const group: GroupElement = {
        id: 'grp',
        type: 'group',
        x,
        y,
        width: 800,
        height: 500,
        rotation: 0,
        opacity: 1,
        children: [a, line].map((m) => ({ ...m, x: m.x - x, y: m.y - y })),
      }
      doc.pages[0]!.elements = [
        group,
        ...doc.pages[0]!.elements.filter((e) => e !== a && e !== line),
      ]
      const { bytes } = await savePptxOnto(doc, base)
      const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
      const ids = new Set([...slide.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => m[1]))
      const st = /<a:stCxn id="(\d+)" idx="3"\/>/.exec(slide)
      const end = /<a:endCxn id="(\d+)" idx="1"\/>/.exec(slide)
      expect(st && ids.has(st[1])).toBe(true)
      expect(end && ids.has(end[1])).toBe(true)
    })

    it('a slide that would be written as malformed XML stops the save', async () => {
      const { base } = await glued()
      const opened = await openPptx(base.bytes)
      const slide = opened.deck.slides[0]!
      slide.elements[0]!.anchor.originalXml = '<p:sp><p:nvSpPr></p:sp>'
      slide.structureDirty = true
      await expect(savePptx(opened)).rejects.toThrow(/damaged XML in ppt\/slides\/slide1\.xml/)
    })

    it('a slide rewritten before the save as malformed XML stops the save', async () => {
      const { base } = await glued()
      const opened = await openPptx(base.bytes)
      appendRawElements(opened, 0, ['<p:sp><p:nvSpPr></p:spPr></p:sp>'])
      await expect(savePptx(opened)).rejects.toThrow(/damaged XML in ppt\/slides\/slide1\.xml/)
    })

    it('a slide pasted as malformed XML stops the save', async () => {
      const { base } = await glued()
      const opened = await openPptx(base.bytes)
      const bundle = copySlide(opened, 0)!
      pasteSlide(opened, 0, {
        ...bundle,
        slideXml: bundle.slideXml.replace(
          '</p:spTree>',
          '<p:sp><p:nvSpPr></p:spPr></p:sp></p:spTree>',
        ),
      })
      await expect(savePptx(opened)).rejects.toThrow(/damaged XML in ppt\/slides\/slide2\.xml/)
    })

    it('a slide with a bare ampersand stops the save, a reference does not', async () => {
      const { base } = await glued()
      const opened = await openPptx(base.bytes)
      const bundle = copySlide(opened, 0)!
      const named = (name: string) => ({
        ...bundle,
        slideXml: bundle.slideXml.replace(/(<p:cNvPr\b[^>]*\bname=")[^"]*"/, `$1${name}"`),
      })
      pasteSlide(opened, 0, named('Sales &amp; Marketing &#38; &#x26;'))
      await expect(savePptx(opened)).resolves.toBeInstanceOf(Uint8Array)
      pasteSlide(opened, 0, named('Sales & Marketing'))
      await expect(savePptx(opened)).rejects.toThrow(/damaged XML in ppt\/slides\/slide3\.xml/)
    })

    it('a connector glued to a group with a hidden shape is glued to the group, not to the other', async () => {
      const { doc, base, a, b, line } = await glued()
      const group: GroupElement = {
        id: 'pair',
        type: 'group',
        x: 100,
        y: 100,
        width: 1000,
        height: 600,
        rotation: 0,
        opacity: 1,
        children: [a, { ...b, hidden: true }].map((m) => ({ ...m, x: m.x - 100, y: m.y - 100 })),
      }
      line.connector = { kind: 'elbow', end: { id: 'pair', site: 1 } }
      doc.pages[0]!.elements = [group, line]
      const { bytes } = await savePptxOnto(doc, base)
      const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
      const id = /<p:nvGrpSpPr>\s*<p:cNvPr id="(\d+)" name="Group/.exec(slide)![1]
      expect(/<a:endCxn id="(\d+)"/.exec(slide)![1]).toBe(id)
    })

    it('a connector glued to a group is not glued to one of its shapes', async () => {
      const { doc, base, a, b, line } = await glued()
      // a and b side by side in a group; the connector's end names the group
      const group: GroupElement = {
        id: 'pair',
        type: 'group',
        x: 100,
        y: 100,
        width: 1000,
        height: 600,
        rotation: 0,
        opacity: 1,
        children: [a, b].map((m) => ({ ...m, x: m.x - 100, y: m.y - 100 })),
      }
      line.connector = { kind: 'elbow', end: { id: 'pair', site: 1 } }
      doc.pages[0]!.elements = [group, line]
      const { bytes } = await savePptxOnto(doc, base)
      const slide = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
      const shapeIds = [
        ...slide.matchAll(/<p:sp>\s*<p:nvSpPr>\s*<p:cNvPr\b[^>]*\bid="(\d+)"/g),
      ].map((m) => m[1])
      const end = /<a:endCxn id="(\d+)"/.exec(slide)?.[1]
      expect(end === undefined || !shapeIds.includes(end)).toBe(true)
    })

    /** the glued deck with shape A and the connector in a group, shape B outside it; the
     * connector's endCxn as `endCxn` spells it */
    async function groupedWithOneEnd(endCxn: (id: string) => string) {
      const exported = await glued()
      const zip = unzipSync(exported.base.bytes)
      const path = 'ppt/slides/slide1.xml'
      const xml = strFromU8(zip[path]!)
      const [aXml, bXml] = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
      const lineXml = xml
        .match(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/)![0]
        .replace(/<a:endCxn\b[^>]*\bid="(\d+)"[^>]*\/>/, (_m, id: string) => endCxn(id))
      const [cx, cy] = [1920 * EMU_PER_PX, 1080 * EMU_PER_PX]
      const box = `<a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/>`
      const first = xml.indexOf('<p:sp>')
      const last = xml.lastIndexOf('</p:cxnSp>') + '</p:cxnSp>'.length
      zip[path] = strToU8(
        xml.slice(0, first) +
          '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="100" name="Group"/><p:cNvGrpSpPr/><p:nvPr/>' +
          `</p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box}${box.replace('off', 'chOff').replace('ext', 'chExt')}` +
          `</a:xfrm></p:grpSpPr>${aXml}${lineXml}</p:grpSp>${bXml}` +
          xml.slice(last),
      )
      const bytes = zipSync(zip)
      const { doc, source } = await importPptx(bytes)
      const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
      const group = doc.pages[0]!.elements.find((e) => e.type === 'group') as GroupElement
      ;(group.children.find((c) => c.type === 'line') as LineElement).stroke = '#0000ff'
      const saved = strFromU8(unzipSync((await savePptxOnto(doc, base)).bytes)[path]!)
      const bId = /<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(bXml)![1]
      return { saved, bId }
    }

    it('recolouring a grouped connector keeps its end on a shape outside the group', async () => {
      const { saved, bId } = await groupedWithOneEnd((id) => `<a:endCxn id="${id}" idx="1"/>`)
      expect(saved).toMatch(new RegExp(`<a:endCxn\\b[^>]*\\bid=["']${bId}["']`))
      expect(saved).toMatch(/<a:stCxn\b/)
    })

    it('a grouped connector glued again to another top-level shape takes the new shape', async () => {
      const exported = await glued()
      const zip = unzipSync(exported.base.bytes)
      const path = 'ppt/slides/slide1.xml'
      const xml = strFromU8(zip[path]!)
      const [aXml, bXml] = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
      const lineXml = xml.match(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/)![0]
      // a small shape S shares the group with the connector; A and B stay outside it
      const sXml = aXml!
        .replace(/(<p:cNvPr\b[^>]*\bid=")\d+"/, '$150"')
        .replace(/name="[^"]*"/, 'name="S"')
      const [cx, cy] = [1920 * EMU_PER_PX, 1080 * EMU_PER_PX]
      const box = `<a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/>`
      const first = xml.indexOf('<p:sp>')
      const last = xml.lastIndexOf('</p:cxnSp>') + '</p:cxnSp>'.length
      zip[path] = strToU8(
        xml.slice(0, first) +
          `${aXml}${bXml}` +
          '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="100" name="Group"/><p:cNvGrpSpPr/><p:nvPr/>' +
          `</p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box}${box.replace('off', 'chOff').replace('ext', 'chExt')}` +
          `</a:xfrm></p:grpSpPr>${lineXml}${sXml}</p:grpSp>` +
          xml.slice(last),
      )
      const bytes = zipSync(zip)
      const { doc, source } = await importPptx(bytes)
      const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
      const shapes = doc.pages[0]!.elements.filter((e) => e.type === 'shape')
      const group = doc.pages[0]!.elements.find((e) => e.type === 'group') as GroupElement
      const line = group.children.find((c) => c.type === 'line') as LineElement
      // its end, glued to B, goes to A now
      line.connector = {
        ...(line.connector ?? { kind: 'elbow' }),
        end: { id: shapes[0]!.id, site: 1 },
      }
      line.stroke = '#0000ff'
      const saved = strFromU8(unzipSync((await savePptxOnto(doc, base)).bytes)[path]!)
      const aId = /<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(aXml!)![1]
      expect(saved).toMatch(new RegExp(`<a:endCxn\\b[^>]*\\bid=["']${aId}["']`))
    })

    it('a grouped connector glued again to a shape added in the same save takes the new shape', async () => {
      const exported = await glued()
      const zip = unzipSync(exported.base.bytes)
      const path = 'ppt/slides/slide1.xml'
      const xml = strFromU8(zip[path]!)
      const [aXml, bXml] = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
      const lineXml = xml.match(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/)![0]
      const [cx, cy] = [1920 * EMU_PER_PX, 1080 * EMU_PER_PX]
      const box = `<a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/>`
      const first = xml.indexOf('<p:sp>')
      const last = xml.lastIndexOf('</p:cxnSp>') + '</p:cxnSp>'.length
      zip[path] = strToU8(
        xml.slice(0, first) +
          '<p:grpSp><p:nvGrpSpPr><p:cNvPr id="100" name="Group"/><p:cNvGrpSpPr/><p:nvPr/>' +
          `</p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box}${box.replace('off', 'chOff').replace('ext', 'chExt')}` +
          `</a:xfrm></p:grpSpPr>${aXml}${lineXml}</p:grpSp>${bXml}` +
          xml.slice(last),
      )
      const bytes = zipSync(zip)
      const { doc, source } = await importPptx(bytes)
      const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
      const group = doc.pages[0]!.elements.find((e) => e.type === 'group') as GroupElement
      const line = group.children.find((c) => c.type === 'line') as LineElement
      // C comes after the group on the page, so it is written after the group's connector
      const c = createShape({ id: 'c', x: 1250, y: 500, width: 200, height: 100, fill: '#00f' })
      doc.pages[0]!.elements.push(c)
      line.connector = { ...(line.connector ?? { kind: 'elbow' }), end: { id: 'c', site: 1 } }
      line.stroke = '#0000ff'
      const saved = (await savePptxOnto(doc, base)).bytes
      const slide = (await openPptx(saved)).deck.slides[0]!
      const cId = elementSpid(
        slide.elements.find((e) => Math.round(e.transform.offset.x / EMU_PER_PX) === 1250)!,
      )
      const grouped = slide.elements.find((e) => e.type === 'group') as PptxGroup
      expect(grouped.children.find((e) => e.connection)?.connection?.end).toEqual({
        id: cId,
        idx: 1,
      })
    })

    it('a connector grouped in one save follows a shape outside the group written again in the next', async () => {
      const { doc, base, a, b, line } = await glued()
      const group: GroupElement = {
        id: 'grp',
        type: 'group',
        x: 100,
        y: 100,
        width: 800,
        height: 500,
        rotation: 0,
        opacity: 1,
        children: [a, line].map((m) => ({ ...m, x: m.x - 100, y: m.y - 100 })),
      }
      doc.pages[0]!.elements = [group, b]
      const first = await savePptxOnto(doc, base)
      expect(await connection(first.bytes)).toEqual({ start: 'A:3', end: 'B:1' })
      const snapshot = structuredClone(doc)
      ;(b as ShapeElement).fill = '#0000ff'
      const second = await savePptxOnto(doc, { bytes: first.bytes, source: first.source, snapshot })
      expect(await connection(second.bytes)).toEqual({ start: 'A:3', end: 'B:1' })
    })

    it('recolouring a grouped connector reads its glue in any attribute order and quotes', async () => {
      const { saved, bId } = await groupedWithOneEnd((id) => `<a:endCxn idx='1' id='${id}'/>`)
      expect(saved).toMatch(new RegExp(`<a:endCxn\\b[^>]*\\bid=["']${bId}["']`))
    })

    it('recolouring a connector inside a group keeps its glue', async () => {
      const exported = await glued()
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
      ;(group.children[2] as LineElement).stroke = '#0000ff'
      const saved = (await savePptxOnto(doc, base)).bytes
      const live = (await openPptx(saved)).deck.slides[0]!.elements[0] as PptxGroup
      const [sa, sb, connector] = live.children
      expect(connector!.connection).toEqual({
        start: { id: Number(sa!.nvId), idx: 3 },
        end: { id: Number(sb!.nvId), idx: 1 },
      })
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
