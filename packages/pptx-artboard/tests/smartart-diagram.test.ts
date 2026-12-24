// SPDX-License-Identifier: Apache-2.0
// A SmartArt data part read into the diagram model (docs/spec/smartart.md, PowerPoint files).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createDocument,
  createPage,
  editDiagram,
  isDiagram,
  smartArt,
  SMARTART_LAYOUTS,
  type GroupElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { openPptx } from '@gladoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportLosses, exportPptx, importPptx, savePptxOnto } from '../src/index'
import { diagramFromData } from '@gladoffice/diagram-core/ooxml'

const fixture = () =>
  new Uint8Array(
    readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/06-smartart.pptx')),
  )

const DATA = `<dgm:dataModel xmlns:dgm="d" xmlns:a="a"><dgm:ptLst>
<dgm:pt modelId="0" type="doc"/>
<dgm:pt modelId="1"><dgm:t><a:p><a:r><a:t>Plan</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="2"><dgm:t><a:p><a:r><a:t>Build</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="3"><dgm:t><a:p><a:r><a:t>Test </a:t></a:r><a:r><a:t>it</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="9" type="pres"/>
</dgm:ptLst><dgm:cxnLst>
<dgm:cxn modelId="c2" srcId="0" destId="2" srcOrd="1"/>
<dgm:cxn modelId="c1" srcId="0" destId="1" srcOrd="0"/>
<dgm:cxn modelId="c3" srcId="1" destId="3" srcOrd="0"/>
<dgm:cxn modelId="c4" type="presOf" srcId="1" destId="9" srcOrd="0"/>
</dgm:cxnLst></dgm:dataModel>`

describe('SmartArt data', () => {
  it('reads the outline of a data part in parOf order', () => {
    const d = diagramFromData(DATA, 'process1')
    expect(d?.layout).toBe('basic-process')
    expect(d?.nodes.map((n) => [n.text, n.level])).toEqual([
      ['Plan', 0],
      ['Test it', 1],
      ['Build', 0],
    ])
  })

  it('a picture placeholder’s fill is its node’s picture', () => {
    const xml = DATA.replace(
      '<dgm:pt modelId="9" type="pres"/>',
      '<dgm:pt modelId="9" type="pres"><dgm:prSet presAssocID="2"/><dgm:spPr><a:blipFill><a:blip r:embed="rId7"/></a:blipFill></dgm:spPr></dgm:pt>',
    )
    const d = diagramFromData(xml, 'process1', (rel) =>
      rel === 'rId7' ? 'data:image/png;base64,AA==' : undefined,
    )
    expect(d?.nodes.map((n) => n.picture)).toEqual([
      undefined,
      undefined,
      'data:image/png;base64,AA==',
    ])
    // an edit would drop a picture that cannot be read
    expect(diagramFromData(xml, 'process1', () => undefined)).toBeNull()
  })

  it('a layout that is not ours keeps the drawing only', () => {
    expect(diagramFromData(DATA, 'hList1')).toBeNull()
    expect(diagramFromData(DATA, undefined)).toBeNull()
    expect(diagramFromData('<not xml', 'process1')).toBeNull()
  })

  it('a SmartArt whose layout is ours imports its outline beside its drawing', async () => {
    const { doc } = await importPptx(fixture())
    const groups = doc.pages
      .slice(0, 2)
      .map((p) => p.elements.find((el) => el.type === 'group') as GroupElement)
    expect(groups[0]!.diagram?.layout).toBe('basic-list')
    expect(groups[0]!.diagram?.nodes.map((n) => n.text)).toEqual([
      'Parcel',
      'Pallet',
      'Cold chain',
      'Freight',
      'Returns',
    ])
    const second = groups[1]!.diagram!.nodes
    expect(second.filter((n) => n.level === 0).map((n) => n.text)).toEqual([
      'People',
      'Fleet',
      'Hubs',
      'Customers',
    ])
    expect(second[1]).toMatchObject({ text: '120 seasonal drivers', level: 1 })
    // the drawing PowerPoint stored stays what is shown
    expect(groups[0]!.children.filter((el) => el.type === 'shape')).toHaveLength(5)
  })

  it('every layout exports as SmartArt and imports with the same outline', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Diagrams' })
    doc.pages = SMARTART_LAYOUTS.map(({ id }) => {
      const page = createPage()
      const nodes = [
        { id: 'a', text: 'Plan', level: 0 },
        { id: 'b', text: 'Scope\nBudget', level: 1 },
        { id: 'c', text: 'Build ', level: 0 },
        { id: 'd', text: 'Ship', level: 0 },
      ]
      page.elements.push({ ...smartArt(id, 1200, 700, '', { layout: id, nodes }), x: 300, y: 200 })
      return page
    })
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    const opened = await openPptx(bytes)
    const paths = [...opened.archive.entries.keys()]
    expect(paths.filter((p) => /^ppt\/diagrams\/data\d+\.xml$/.test(p))).toHaveLength(10)
    expect(paths.filter((p) => /^ppt\/diagrams\/drawing\d+\.xml$/.test(p))).toHaveLength(10)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = await importPptx(bytes)
    back.doc.pages.forEach((page, i) => {
      const group = page.elements.find((el) => el.type === 'group') as GroupElement
      expect(group.diagram?.layout).toBe(SMARTART_LAYOUTS[i]!.id)
      expect(group.diagram?.nodes.map((n) => [n.text, n.level])).toEqual([
        ['Plan', 0],
        ['Scope\nBudget', 1],
        ['Build ', 0],
        ['Ship', 0],
      ])
      // the drawing PowerPoint shows is ours, in place
      expect(group.children.length).toBeGreaterThan(3)
      expect(Math.abs(group.x - 300)).toBeLessThan(2)
      expect(Math.abs(group.y - 200)).toBeLessThan(2)
    })
  })

  it('a node picture exports as its point’s fill and in the drawing', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Pictures' })
    const group = smartArt('basic-list', 800, 400, '', {
      layout: 'basic-list',
      nodes: [
        { id: 'a', text: 'Face', level: 0, picture: PNG },
        { id: 'b', text: 'Plain', level: 0 },
      ],
    })
    doc.pages[0]!.elements.push(group)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const opened = await openPptx(bytes)
    const read = (p: string) => opened.archive.readText(p) ?? ''
    // the node's point holds the picture through the data part's own rels
    const embed = /<a:blip r:embed="([^"]+)"/.exec(read('ppt/diagrams/data1.xml'))?.[1]
    expect(embed).toBeTruthy()
    const media = (rels: string, id: string) =>
      new RegExp(`Id="${id}"[^>]*Target="\\.\\./media/([^"]+)"`).exec(rels)?.[1]
    const target = media(read('ppt/diagrams/_rels/data1.xml.rels'), embed!)
    expect(opened.archive.entries.has(`ppt/media/${target}`)).toBe(true)
    // and the drawing shows it as a filled shape
    const drawing = read('ppt/diagrams/drawing1.xml')
    expect(drawing).not.toContain('<dsp:pic')
    const inDrawing = /<a:blip r:embed="([^"]+)"/.exec(drawing)?.[1]
    expect(media(read('ppt/diagrams/_rels/drawing1.xml.rels'), inDrawing!)).toBe(target)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as GroupElement
    expect(back.diagram?.nodes.map((n) => n.text)).toEqual(['Face', 'Plain'])
    // the picture comes back into the outline, and the slide keeps no rel to it
    expect(back.diagram?.nodes[0]!.picture).toMatch(/^data:image\/png;base64,/)
    expect(back.diagram?.nodes[1]!.picture).toBeUndefined()
    expect(read('ppt/slides/_rels/slide1.xml.rels')).not.toContain('/image"')
    expect(back.children.some((c) => c.type === 'shape' && c.fillImage)).toBe(true)
  })

  it('a rotated diagram saves as its shapes with an export note', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Turned' })
    const group = { ...smartArt('basic-process', 800, 400, 'Step'), rotation: 30, name: 'Team' }
    doc.pages[0]!.elements.push(group)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([{ page: 0, kind: 'smartart', element: 'Team' }])
    const opened = await openPptx(bytes)
    expect([...opened.archive.entries.keys()].some((p) => p.startsWith('ppt/diagrams/'))).toBe(
      false,
    )
    expect(opened.deck.slides[0]!.elements.length).toBeGreaterThan(1)
    // an element in the file is not counted as one left out
    expect(exportLosses(notice)).toEqual({ lost: [], effects: [], smartArtAsShapes: [1] })
  })

  it('text typed into a node saves in the outline PowerPoint draws from', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Typed' })
    const group = smartArt('basic-list', 800, 400, 'Text')
    group.children.find((c): c is TextElement => c.type === 'text')!.text = 'Typed'
    doc.pages[0]!.elements.push(group)
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as GroupElement
    expect(back.diagram?.nodes.map((n) => n.text)).toEqual(['Typed', 'Text', 'Text'])
  })

  it('links and animations of a diagram’s own shapes keep it as shapes', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Linked' })
    doc.pages.push(createPage())
    const linked = smartArt('basic-list', 800, 400, 'Text')
    linked.children[0]!.link = { page: doc.pages[1]!.id }
    const run = smartArt('basic-list', 800, 400, 'Text')
    const text = run.children.find((c): c is TextElement => c.type === 'text')!
    text.paragraphs = [{ runs: [{ text: text.text, href: `page:${doc.pages[1]!.id}` }] }]
    const whole = { ...smartArt('basic-list', 800, 400, 'Text'), link: { url: 'https://a.test/' } }
    doc.pages[0]!.elements.push(linked, run, whole)
    const { bytes, notice } = await exportPptx(doc)
    expect(notice.map((n) => n.kind)).toEqual(['smartart', 'smartart'])
    const opened = await openPptx(bytes)
    const slide = opened.archive.readText('ppt/slides/slide1.xml')!
    expect(slide.match(/<p:graphicFrame>/g)).toHaveLength(1)
    expect(slide).toMatch(/<p:cNvPr id="\d+" name="Basic Block List"><a:hlinkClick /)
  })

  it('a file’s own SmartArt stays byte for byte beside an edit, and a node op writes a new one', async () => {
    const file = fixture()
    const first = await importPptx(file)
    const base = { bytes: file, source: first.source, snapshot: first.doc }
    const parts = async (bytes: Uint8Array) => {
      const { entries } = (await openPptx(bytes)).archive
      return new Map(
        [...entries]
          .filter(([path]) => path.startsWith('ppt/diagrams/'))
          .map(([path, b]) => [path, new TextDecoder().decode(b)]),
      )
    }
    const before = await parts(file)
    const doc = structuredClone(first.doc)
    doc.pages[0]!.elements.push(smartArt('basic-process', 800, 400, 'New'))
    const beside = await savePptxOnto(doc, base)
    const after = await parts(beside.bytes)
    for (const [path, xml] of before) expect(after.get(path), path).toBe(xml)
    expect(after.size).toBe(before.size + 5)

    // the first node op draws the file's diagram in our layout: it saves as SmartArt again
    const edited = structuredClone(first.doc)
    const group = edited.pages[0]!.elements.find((el) => el.type === 'group')!
    if (!isDiagram(group)) throw new Error('not a diagram')
    editDiagram(group, { op: 'add', text: 'Customs' })
    const saved = await savePptxOnto(edited, base)
    expect(saved.notice).toEqual([])
    const back = await importPptx(saved.bytes)
    const read = back.doc.pages[0]!.elements.find((el) => el.type === 'group') as GroupElement
    expect(read.diagram?.nodes.map((n) => n.text)).toEqual([
      'Parcel',
      'Pallet',
      'Cold chain',
      'Freight',
      'Returns',
      'Customs',
    ])
    // the next save finds the frame the first one wrote
    const again = structuredClone(edited)
    again.pages[0]!.elements.find((el) => el.type === 'group')!.x += 10
    const moved = await savePptxOnto(again, {
      bytes: saved.bytes,
      source: saved.source,
      snapshot: edited,
    })
    expect(await parts(moved.bytes)).toEqual(await parts(saved.bytes))
  })
})

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
