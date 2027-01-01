// SPDX-License-Identifier: Apache-2.0
// Mind maps and flowcharts in PowerPoint files (docs/spec/diagrams.md, Files).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createPage,
  createShape,
  editDiagram,
  propagateMasters,
  smartArt,
  syncDiagramText,
  type ArtboardDocument,
  type DiagramGroup,
  type GroupElement,
  type LineElement,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { ungroupElements } from '@gladoffice/artboard/utils/arrange'
import { diagramFromText, type DiagramLayout } from '@gladoffice/diagram-core'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const FLOW = '(Start)\nWrite\nGood? -> [No] Write\n  [Yes] Print\n(End)'
const OUTLINES: [DiagramLayout, string][] = [
  ['flowchart-down', FLOW],
  ['flowchart-right', FLOW],
  ['mind-map', 'Root\n  A\n    a1\n  B'],
]
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const deck = () => {
  const doc = createDocument({ width: 1920, height: 1080, name: 'Diagrams' })
  doc.pages = OUTLINES.map(([layout, text]) => {
    const page = createPage()
    const group = smartArt(layout, 1200, 800, '', diagramFromText(layout, text))
    page.elements.push({ ...group, x: 300, y: 100 })
    return page
  })
  return doc
}
const lines = (g: GroupElement) => g.children.filter((c): c is LineElement => c.type === 'line')
const groupOn = (doc: ArtboardDocument, page = 0) =>
  doc.pages[page]!.elements.find((e) => e.type === 'group') as DiagramGroup
const nodeOf = (g: GroupElement, part: string, type: 'shape' | 'text') =>
  g.children.find((c) => c.type === type && g.diagramParts?.[c.id] === part)!
/** what each child is and draws, with its box */
const drawn = (g: GroupElement) =>
  g.children.map((c) => [c.type, g.diagramParts![c.id], !!c.hidden] as const)

/** the file with part `path` rewritten, as another program would */
function patched(bytes: Uint8Array, path: string, change: (xml: string) => string) {
  const files = unzipSync(bytes)
  const was = strFromU8(files[path]!)
  const now = change(was)
  expect(now).not.toBe(was)
  return zipSync({ ...files, [path]: strToU8(now) })
}
const SLIDE = 'ppt/slides/slide1.xml'
const shapeXml = (xml: string, text: string) =>
  xml
    .match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
    .find((sp) => sp.includes(`<a:t>${text}</a:t>`) && !sp.includes('txBox'))!

async function opened(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
  return { doc, base }
}
const tagParts = (bytes: Uint8Array) =>
  Object.keys(unzipSync(bytes)).filter((p) => /^ppt\/tags\/.+/.test(p))
async function valid(bytes: Uint8Array) {
  if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
}

describe('mind maps and flowcharts in PowerPoint', () => {
  it('a flowchart is shapes with text and joined connectors in PowerPoint', async () => {
    const { bytes, notice } = await exportPptx(deck())
    expect(notice).toEqual([])
    await valid(bytes)
    const { archive } = await openPptx(bytes)
    const slide = archive.readText(SLIDE)!
    const connectors = slide.match(/<p:cxnSp>[\s\S]*?<\/p:cxnSp>/g)!
    expect(connectors.length).toBeGreaterThanOrEqual(5)
    const ids = new Set([...slide.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]!))
    for (const c of connectors) {
      const [from, to] = [/<a:stCxn id="(\d+)"/, /<a:endCxn id="(\d+)"/].map((r) => r.exec(c)![1]!)
      expect(ids.has(from) && ids.has(to)).toBe(true)
    }
    expect(shapeXml(slide, 'Good?')).toContain('prst="flowChartDecision"')
    expect(shapeXml(slide, 'Start')).toContain('prst="flowChartTerminator"')
    // the links' labels are the only text boxes
    expect(slide.match(/txBox="1"/g)).toHaveLength(2)
    expect([...archive.entries.keys()].some((p) => p.startsWith('ppt/diagrams/'))).toBe(false)
  })

  it('a bent connector keeps its bend through PowerPoint', async () => {
    const doc = deck()
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes)
    back.pages.forEach((page, i) => {
      const was = lines(doc.pages[i]!.elements[0] as GroupElement)
      const now = lines(page.elements.find((e) => e.type === 'group') as GroupElement)
      expect(now).toHaveLength(was.length)
      now.forEach((l, k) => {
        const { kind, vertical, bend = 0.5, start, end } = was[k]!.connector!
        expect(l.connector).toMatchObject({
          kind,
          ...(vertical && kind === 'elbow' ? { vertical } : {}),
        })
        expect(l.connector!.bend ?? 0.5).toBeCloseTo(bend, 2)
        expect([l.connector!.start?.site, l.connector!.end?.site]).toEqual([start!.site, end!.site])
      })
    })
  })

  it('a diagram comes back from PowerPoint with its outline, parts, pictures and collapsed branches', async () => {
    const doc = deck()
    editDiagram(groupOn(doc, 2), { op: 'setPicture', id: 'n4', picture: PNG })
    editDiagram(groupOn(doc, 2), { op: 'collapse', id: 'n2' })
    editDiagram(groupOn(doc, 2), { op: 'setText', id: 'n4', text: '"B" & <b>\nnext' })
    editDiagram(groupOn(doc, 0), { op: 'setText', id: 'n2', text: '' })
    const { bytes } = await exportPptx(doc)
    await valid(bytes)
    const { doc: back } = await importPptx(bytes)
    for (const i of doc.pages.keys()) {
      const [was, now] = [groupOn(doc, i), groupOn(back, i)]
      expect(now.diagram).toEqual(was.diagram)
      expect(drawn(now)).toEqual(drawn(was))
      for (const [k, c] of now.children.entries()) {
        const o = was.children[k]!
        for (const side of ['x', 'y'] as const)
          expect(Math.abs(c[side] + c[side === 'x' ? 'width' : 'height'] / 2)).toBeCloseTo(
            Math.abs(o[side] + o[side === 'x' ? 'width' : 'height'] / 2),
            -1,
          )
      }
      const ids = new Set(now.children.map((c) => c.id))
      // (a hidden link is drawn for the open branch, away from the shapes that show)
      for (const l of lines(now).filter((l) => !l.hidden))
        expect(ids.has(l.connector!.start!.id)).toBe(true)
    }
  })

  it('a reopened diagram goes on being edited', async () => {
    const doc = deck()
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes)
    for (const d of [doc, back]) {
      editDiagram(groupOn(d), { op: 'setKind', id: 'n2', kind: 'decision' })
      editDiagram(groupOn(d, 2), { op: 'add', text: 'C' })
    }
    for (const i of [0, 2]) {
      const look = (d: ArtboardDocument) =>
        groupOn(d, i).children.map((c) => [
          c.type,
          Math.round(c.x),
          Math.round(c.y),
          Math.round(c.width),
          'shapeId' in c ? [c.shapeId, String(c.fill).toLowerCase()] : 0,
          'text' in c ? [c.text, c.fontSize, c.align, c.verticalAlign, c.insets] : 0,
        ])
      expect(look(back)).toEqual(look(doc))
    }
  })

  it('text typed in PowerPoint is the node’s', async () => {
    const { bytes } = await exportPptx(deck())
    const typed = patched(bytes, SLIDE, (xml) => xml.replace('<a:t>Print</a:t>', '<a:t>Send</a:t>'))
    const group = groupOn((await importPptx(typed)).doc)
    expect(group.diagram.nodes.map((n) => n.text)).toEqual([
      'Start',
      'Write',
      'Good?',
      'Send',
      'End',
    ])
  })

  it('a diagram whose shapes no longer fit its outline opens as its shapes', async () => {
    const { bytes } = await exportPptx(deck())
    const print = shapeXml(strFromU8(unzipSync(bytes)[SLIDE]!), 'Print')
    const id = /<p:cNvPr id="(\d+)"/.exec(print)![1]!
    const changes: Record<string, (xml: string) => string> = {
      removed: (xml) => xml.replace(print, ''),
      added: (xml) => xml.replace(print, print + print.replace(`id="${id}"`, 'id="990"')),
      replaced: (xml) => xml.replace(print, print.replace(`id="${id}"`, 'id="990"')),
      turned: (xml) => xml.replace(print, print.replace('<a:xfrm>', '<a:xfrm rot="600000">')),
    }
    for (const [name, change] of Object.entries(changes)) {
      const { doc, base } = await opened(patched(bytes, SLIDE, change))
      const group = groupOn(doc)
      expect([group.diagram, group.diagramParts], name).toEqual([undefined, undefined])
      expect(JSON.stringify(group).includes('"text":"Print"'), name).toBe(name !== 'removed')
      // and is saved as it was
      group.x += 50
      await valid((await savePptxOnto(doc, base)).bytes)
    }
    // shapes moved, recoloured or in another order still are the diagram's
    const restacked = patched(bytes, SLIDE, (xml) =>
      xml.replace(print, '').replace(/<p:sp>/, () => `${print}<p:sp>`),
    )
    const group = groupOn((await importPptx(restacked)).doc)
    expect((nodeOf(group, 'n4', 'text') as TextElement).text).toBe('Print')
  })

  it('a diagram moved and stretched as a whole keeps its outline', async () => {
    const { bytes } = await exportPptx(deck())
    // as PowerPoint writes it: the children's own places change with the group's
    const moved = patched(bytes, SLIDE, (xml) =>
      xml
        .replace(/<a:(off|chOff) x="(\d+)"/g, (_, of, x) => `<a:${of} x="${(x * 1.3 + 9000) | 0}"`)
        .replace(/<a:(ext|chExt) cx="(\d+)"/g, (_, of, x) => `<a:${of} cx="${(x * 1.3) | 0}"`),
    )
    const { doc, base } = await opened(moved)
    expect(groupOn(doc).diagram.nodes).toHaveLength(5)
    const g = groupOn(doc)
    Object.assign(g, { x: g.x + 30, width: g.width + 200, height: g.height + 50 })
    const saved = await savePptxOnto(doc, base)
    expect(groupOn((await importPptx(saved.bytes)).doc).diagram.nodes).toHaveLength(5)
    // a node moved here is as the user drew it
    const { doc: again, base: from } = await opened(saved.bytes)
    nodeOf(groupOn(again), 'n2', 'shape').x += 60
    nodeOf(groupOn(again), 'n2', 'text').x += 60
    const last = await savePptxOnto(again, from)
    expect(groupOn((await importPptx(last.bytes)).doc).diagram.nodes).toHaveLength(5)
  })

  it('a node turned, moved, resized, rejoined or of another text size in PowerPoint makes the diagram shapes', async () => {
    const doc = deck()
    const text = nodeOf(groupOn(doc), 'n2', 'text') as TextElement
    text.insets = { l: 4, t: 0, r: 0, b: 0 }
    groupOn(doc).width *= 1.5
    const { bytes } = await exportPptx(doc)
    expect(groupOn((await importPptx(bytes)).doc).diagram.nodes).toHaveLength(5)
    const slide = strFromU8(unzipSync(bytes)[SLIDE]!)
    // the shape right before its text's box
    const shape = slide
      .slice(0, slide.indexOf('<a:t>Write</a:t>'))
      .match(/<p:sp>[\s\S]*?<\/p:sp>/g)!
      .at(-1)!
    const end = shapeXml(slide, 'End')
    for (const [was, now] of [
      [shape, shape.replace('<a:xfrm>', '<a:xfrm rot="1800000">')],
      [end, end.replace(/ sz="\d+"/g, ' sz="2600"')],
      [end, end.replace(/<a:off x="\d+"/, '<a:off x="0"')],
      [end, end.replace(/ cx="(\d+)"/, (_, cx: string) => ` cx="${Number(cx) * 2}"`)],
      [/<a:endCxn id="\d+"/.exec(slide)![0], `<a:endCxn id="${/ id="(\d+)"/.exec(end)![1]}"`],
    ] as const) {
      const group = groupOn(
        (await importPptx(patched(bytes, SLIDE, (x) => x.replace(was, now)))).doc,
      )
      expect(group.diagram).toBeUndefined()
    }
  })

  it('the tag part has no word of the diagram', async () => {
    const doc = deck()
    editDiagram(groupOn(doc, 2), { op: 'collapse', id: 'n2' })
    const { bytes } = await exportPptx(doc)
    const files = unzipSync(bytes)
    const tags = tagParts(bytes).map((p) => strFromU8(files[p]!))
    expect(tags).toHaveLength(3)
    for (const word of ['Start', 'Write', 'Good', 'Print', 'End', 'No', 'Yes', 'Root', 'a1'])
      expect(tags.join().includes(word), word).toBe(false)
  })

  it('a decision’s text too wide for its shape’s text rectangle stays a box over it', async () => {
    const doc = deck()
    editDiagram(groupOn(doc), { op: 'setText', id: 'n3', text: '是否已经通过审批' })
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes)
    const width = (d: ArtboardDocument) => nodeOf(groupOn(d), 'n3', 'text').width
    expect(width(back)).toBeCloseTo(width(doc), 0)
    expect(groupOn(back).diagram).toEqual(groupOn(doc).diagram)
  })

  it('a reopened node given a right-to-left text runs that way', async () => {
    const doc = deck()
    const { doc: back } = await importPptx((await exportPptx(doc)).bytes)
    for (const d of [doc, back])
      editDiagram(groupOn(d), { op: 'setText', id: 'n2', text: 'هل انتهيت؟' })
    const rtl = async (d: ArtboardDocument) =>
      strFromU8(unzipSync((await exportPptx(d)).bytes)[SLIDE]!).match(/rtl="1"/g)
    expect(await rtl(back)).toEqual(await rtl(doc))
    expect(await rtl(back)).not.toBeNull()
  })

  it('a file without our tag opens as its shapes', async () => {
    const { bytes } = await exportPptx(deck())
    const without = patched(bytes, SLIDE, (xml) =>
      xml.replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/, ''),
    )
    const broken = patched(bytes, 'ppt/tags/tag1.xml', (xml) =>
      xml.replace(/val="[^"]*"/, 'val="{"'),
    )
    const other = patched(bytes, 'ppt/tags/tag1.xml', (xml) =>
      xml.replace(/name="\w+"/, 'name="X"'),
    )
    for (const file of [without, broken, other]) {
      const { doc } = await importPptx(file)
      const group = groupOn(doc)
      expect(group.diagram).toBeUndefined()
      // a node is one shape with its text
      const node = group.children.find((c) => c.type === 'group') as GroupElement
      expect(node.children.map((c) => c.type)).toEqual(['shape', 'text'])
      expect(groupOn(doc, 1).diagram.nodes).toHaveLength(5)
    }
  })

  it('a text with a look of its own stays a box over its shape', async () => {
    const doc = deck()
    const text = nodeOf(groupOn(doc), 'n2', 'text') as TextElement
    text.insets = { l: 4, t: 0, r: 0, b: 0 }
    const sketched = nodeOf(groupOn(doc, 1), 'n2', 'shape') as ShapeElement
    sketched.strokeKind = 'chalk'
    const faint = groupOn(doc, 2)
    faint.opacity = 0.5
    const { bytes, notice } = await exportPptx(doc)
    await valid(bytes)
    expect(notice.map((n) => [n.page, n.kind])).toEqual([
      [1, 'smartart-shapes'],
      [2, 'smartart-shapes'],
    ])
    const { doc: back } = await importPptx(bytes)
    expect(drawn(groupOn(back))).toEqual(drawn(groupOn(doc)))
    expect((nodeOf(groupOn(back), 'n2', 'text') as TextElement).insets?.l).toBe(4)
    expect(groupOn(back, 1).diagram).toBeUndefined()
  })

  it('a save keeps a moved diagram and writes an edited one with one tag part', async () => {
    const { doc, base } = await opened((await exportPptx(deck())).bytes)
    const tags = tagParts(base.bytes)
    expect(tags).toHaveLength(3)
    groupOn(doc).x += 40
    const moved = await savePptxOnto(doc, base)
    expect(moved.notice).toEqual([])
    const ids = (b: Uint8Array) => strFromU8(unzipSync(b)[SLIDE]!).match(/<p:cNvPr id="\d+"/g)
    expect(ids(moved.bytes)).toEqual(ids(base.bytes))
    expect(groupOn((await importPptx(moved.bytes)).doc).diagram.nodes).toHaveLength(5)

    // typed on the canvas, then a node op
    const next = { bytes: moved.bytes, source: moved.source, snapshot: structuredClone(doc) }
    const typed = nodeOf(groupOn(doc), 'n2', 'text') as TextElement
    typed.text = 'Draft'
    delete typed.paragraphs
    const saved = await savePptxOnto(doc, next)
    expect(saved.notice).toEqual([])
    await valid(saved.bytes)
    expect(tagParts(saved.bytes)).toHaveLength(3)
    const last = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    editDiagram(groupOn(doc), { op: 'add', text: 'Extra' })
    const again = await savePptxOnto(doc, last)
    expect(again.notice).toEqual([])
    await valid(again.bytes)
    expect(tagParts(again.bytes)).toHaveLength(3)
    const back = groupOn((await importPptx(again.bytes)).doc)
    expect(back.diagram).toEqual(syncDiagramText(groupOn(doc)))
    expect(back.diagram.nodes[1]!.text).toBe('Draft')
    expect(strFromU8(unzipSync(again.bytes)[SLIDE]!).match(/Draft/g)).toHaveLength(1)
  })

  it('an ungrouped diagram has each text once', async () => {
    const { doc, base } = await opened((await exportPptx(deck())).bytes)
    ungroupElements(doc, doc.pages[0]!, [groupOn(doc).id])
    const { bytes } = await savePptxOnto(doc, base)
    await valid(bytes)
    const slide = strFromU8(unzipSync(bytes)[SLIDE]!)
    expect(slide).not.toContain('<p:grpSp>')
    for (const word of ['Start', 'Print', 'End'])
      expect(slide.split(`<a:t>${word}</a:t>`), word).toHaveLength(2)
  })

  it('a diagram on a master is saved whole', async () => {
    const { doc, base } = await opened((await exportPptx(deck())).bytes)
    const before = structuredClone(doc.masters!)
    doc.masters!.find((m) => m.kind === 'master')!.page.elements.push(groupOn(deck(), 2))
    propagateMasters(doc, before)
    for (const { bytes } of [await savePptxOnto(doc, base), await exportPptx(doc)]) {
      await valid(bytes)
      const { doc: back } = await importPptx(bytes)
      const master = back.masters!.find((m) => m.kind === 'master')!
      const group = master.page.elements.find((e) => e.type === 'group') as GroupElement
      expect(group.diagram).toBeUndefined()
      expect(group.children).toHaveLength(7)
    }
  })

  it('a copied slide and a diagram in a group keep their outline', async () => {
    const doc = deck()
    const inner = groupOn(doc, 1)
    const outer: GroupElement = {
      ...{ id: 'outer', type: 'group', x: 300, y: 100, width: 1400, height: 800 },
      ...{ rotation: 0, opacity: 1 },
      children: [{ ...inner, x: 0, y: 0 }, createShape({ x: 1250, y: 0, width: 100, height: 100 })],
    }
    doc.pages[1]!.elements = [outer]
    const first = await exportPptx(doc)
    expect(first.notice).toEqual([])
    const { doc: back, base } = await opened(first.bytes)
    const nested = (d: ArtboardDocument) =>
      groupOn(d, 1).children.find((c) => c.type === 'group') as DiagramGroup
    expect(nested(back).diagram).toEqual(inner.diagram)

    editDiagram(nested(back), { op: 'setText', id: 'n2', text: 'Nested' })
    const page = back.pages[0]!
    const ids = [page.id, groupOn(back).id, ...groupOn(back).children.map((c) => c.id)]
    const copied = new Map(ids.map((id) => [`${id}-copy`, id]))
    const copy = ids.reduce((json, id) => json.replaceAll(id, `${id}-copy`), JSON.stringify(page))
    back.pages.push(JSON.parse(copy))
    const saved = await savePptxOnto(back, base, { copied })
    expect(saved.notice).toEqual([])
    await valid(saved.bytes)
    const end = (await importPptx(saved.bytes)).doc
    expect(nested(end).diagram.nodes[1]!.text).toBe('Nested')
    expect(groupOn(end, 3).diagram).toEqual(groupOn(end, 0).diagram)
  })
})
