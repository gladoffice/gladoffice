// SPDX-License-Identifier: Apache-2.0
// A SmartArt data part read into the diagram model (docs/spec/smartart.md, PowerPoint files).
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createDocument,
  createPage,
  editDiagram,
  isDiagram,
  smartArt,
  type CanvasElement,
  type GroupElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { OFFICE_LAYOUTS } from '@gladoffice/diagram-core'
import { openPptx, savePptx } from '@gladoffice/pptx-engine'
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
    doc.pages = OFFICE_LAYOUTS.map((id) => {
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
      expect(group.diagram?.layout).toBe(OFFICE_LAYOUTS[i])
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

  it('a right-to-left diagram exports with PowerPoint’s reversed direction and opens from the right', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'From the right' })
    const nodes = ['بحث', 'تصميم', 'إطلاق'].map((text, i) => ({ id: `n${i}`, text, level: 0 }))
    doc.pages = [...OFFICE_LAYOUTS, 'basic-process' as const].map((layout, i) => {
      const page = createPage()
      // the last one is Arabic that runs from the left, as PowerPoint makes it
      const rtl = i < OFFICE_LAYOUTS.length ? undefined : false
      page.elements.push(smartArt(layout, 1200, 700, '', { layout, nodes, rtl }))
      return page
    })
    const { bytes, notice } = await exportPptx(doc)
    expect(notice).toEqual([])
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const { archive } = await openPptx(bytes)
    doc.pages.forEach((_page, i) => {
      const data = archive.readText(`ppt/diagrams/data${i + 1}.xml`)!
      expect(data.includes('<dgm:dir val="rev"/>')).toBe(i < OFFICE_LAYOUTS.length)
    })
    const back = (await importPptx(bytes)).doc
    const groups = back.pages.map((p) => p.elements[0] as GroupElement)
    expect(groups.map((g) => g.diagram?.rtl)).toEqual([
      ...OFFICE_LAYOUTS.map(() => undefined),
      false,
    ])
    // a node op draws ours in place of the file's drawing, the same way round
    const xs = (i: number) => {
      const group = groups[i]!
      if (!isDiagram(group)) throw new Error('not a diagram')
      editDiagram(group, { op: 'add', text: 'قياس' })
      return group.children.flatMap((c) => (c.type === 'text' ? [c.x] : []))
    }
    const reversed = xs(OFFICE_LAYOUTS.indexOf('basic-process'))
    expect(reversed).toEqual([...reversed].sort((a, b) => b - a))
    const forward = xs(OFFICE_LAYOUTS.length)
    expect(forward).toEqual([...forward].sort((a, b) => a - b))
  })

  it('a right-to-left file without a stored drawing opens from the right', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'No drawing' })
    const layouts = ['basic-process', 'chevron-process', 'basic-list'] as const
    const nodes = ['بحث؟', 'Write?', 'إطلاق'].map((text, i) => ({
      id: `n${i}`,
      text,
      level: 0,
      // a logo: it moves to the other side and still reads
      ...(i ? {} : { picture: PNG }),
    }))
    doc.pages = layouts.map((layout) => {
      const page = createPage()
      page.elements.push(smartArt(layout, 1200, 400, '', { layout, nodes }))
      return page
    })
    const zip = await JSZip.loadAsync((await exportPptx(doc)).bytes)
    for (const n of [1, 2, 3])
      zip.file(
        `ppt/diagrams/drawing${n}.xml`,
        '<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:spTree/></dsp:drawing>',
      )
    const back = (await importPptx(await zip.generateAsync({ type: 'uint8array' }))).doc
    const all = (el: CanvasElement): CanvasElement[] =>
      el.type === 'group'
        ? el.children.flatMap(all).map((c) => ({ ...c, x: c.x + el.x }) as CanvasElement)
        : [el]
    back.pages.forEach((page, i) => {
      const drawn = page.elements.flatMap(all)
      const xs = nodes.map(
        ({ text }) => drawn.find((el) => el.type === 'text' && el.text.includes(text))?.x ?? NaN,
      )
      expect(xs[0], layouts[i]).toBeGreaterThan(xs[1]!)
      expect(xs[1], layouts[i]).toBeGreaterThan(xs[2]!)
      const rtl = nodes.map(({ text }) =>
        drawn.some(
          (el) => el.type === 'text' && el.text.includes(text) && !!el.paragraphs?.[0]?.rtl,
        ),
      )
      expect(rtl, layouts[i]).toEqual([true, false, true])
      const logo = drawn.filter(
        (el) => el.type === 'image' || (el.type === 'shape' && el.fillImage),
      )
      expect(logo.length, layouts[i]).toBeGreaterThan(0)
      expect(
        logo.some((el) => 'flipH' in el && !!el.flipH),
        layouts[i],
      ).toBe(false)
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
    expect(notice).toEqual([{ page: 0, kind: 'smartart-shapes', element: 'Team' }])
    const opened = await openPptx(bytes)
    expect([...opened.archive.entries.keys()].some((p) => p.startsWith('ppt/diagrams/'))).toBe(
      false,
    )
    // one group with its shapes in it, turned as a whole
    expect(opened.deck.slides[0]!.elements).toMatchObject([
      { type: 'group', name: 'Team', transform: { rot: 30 * 60000 } },
    ])
    // an element in the file is not counted as one left out
    expect(exportLosses(notice)).toMatchObject({ lost: [], smartArtAsShapes: [1] })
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
    expect(notice.map((n) => n.kind)).toEqual(['smartart-shapes', 'smartart-shapes'])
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

  it('a replaced or deleted diagram takes its drawing part along', async () => {
    const { doc, base } = await openedFixture()
    const edited = structuredClone(doc)
    editDiagram(diagramOn(edited), { op: 'setText', id: 'n1', text: 'Box' })
    const saved = await savePptxOnto(edited, base)
    const { paths, text } = await diagramParts(saved.bytes)
    expect(paths.filter((p) => p.includes('/drawing'))).toHaveLength(
      (await diagramParts(base.bytes)).paths.filter((p) => p.includes('/drawing')).length,
    )
    expect(text).toContain('Box')
    expect(text).not.toContain('Parcel')

    const gone = structuredClone(edited)
    gone.pages[0]!.elements = gone.pages[0]!.elements.filter((el) => el.type !== 'group')
    const removed = await savePptxOnto(gone, next(saved, edited))
    expect((await diagramParts(removed.bytes)).text).not.toContain('Box')
    // one diagram deleted and another inserted, in one save
    const swapped = structuredClone(gone)
    swapped.pages[0]!.elements.push(smartArt('basic-process', 800, 400, 'New'))
    await expectOneTypeEach((await savePptxOnto(swapped, base)).bytes)
  })

  it('a new diagram takes a number none of the five part kinds uses', async () => {
    const { doc, base } = await openedFixture()
    const opened = await openPptx(base.bytes)
    const data = [...opened.archive.entries.keys()].flatMap(
      (p) => /^ppt\/diagrams\/data(\d+)\.xml$/.exec(p)?.[1] ?? [],
    )
    const left = `ppt/diagrams/drawing${Math.max(...data.map(Number)) + 1}.xml`
    const { entries } = opened.archive
    entries.set(left, entries.get('ppt/diagrams/drawing1.xml')!)
    const types = opened.archive.readText('[Content_Types].xml')!
    entries.set(
      '[Content_Types].xml',
      new TextEncoder().encode(
        types.replace(
          '</Types>',
          `<Override PartName="/${left}" ContentType="application/vnd.ms-office.drawingml.diagramDrawing+xml"/></Types>`,
        ),
      ),
    )
    const withLeft = structuredClone(doc)
    withLeft.pages[0]!.elements.push(smartArt('basic-process', 800, 400, 'New'))
    const saved = await savePptxOnto(withLeft, { ...base, bytes: await savePptx(opened) })
    await expectOneTypeEach(saved.bytes)
  })

  it('a node op undone after a save writes the file’s diagram as SmartArt again', async () => {
    const { doc, base } = await openedFixture()
    const edited = structuredClone(doc)
    editDiagram(diagramOn(edited), { op: 'add', text: 'Customs' })
    const saved = await savePptxOnto(edited, base)
    const undone = await savePptxOnto(structuredClone(doc), next(saved, edited))
    expect(undone.notice).toEqual([])
    const back = diagramOn((await importPptx(undone.bytes)).doc)
    expect(back.diagram.nodes.map((n) => n.text)).toEqual(
      diagramOn(doc).diagram.nodes.map((n) => n.text),
    )
    // drawn as the file drew it
    const look = (g: GroupElement) =>
      g.children.map((c) => [c.type, c.type === 'shape' ? c.fill : '', Math.round(c.x)])
    expect(look(back)).toEqual(look(diagramOn(doc)))
  })

  it('a copy of a file’s diagram with a node picture saves as SmartArt', async () => {
    const own = createDocument({ width: 1920, height: 1080, name: 'Picture' })
    const nodes = [
      { id: 'a', text: 'Face', level: 0, picture: PNG },
      { id: 'b', text: 'Plain', level: 0 },
    ]
    own.pages[0]!.elements.push(
      smartArt('basic-list', 800, 400, '', { layout: 'basic-list', nodes }),
    )
    const { doc } = await importPptx((await exportPptx(own)).bytes)
    const again = await exportPptx(doc)
    expect(again.notice).toEqual([])
    const back = diagramOn((await importPptx(again.bytes)).doc)
    expect(back.diagram.nodes.map((n) => !!n.picture)).toEqual([true, false])
  })

  it('text typed into a file’s drawing saves as shapes, and the save says so', async () => {
    const { doc, base } = await openedFixture()
    const typed = structuredClone(doc)
    const group = diagramOn(typed)
    const text = textIn(group.children)!
    text.text = 'Parcels!'
    text.paragraphs = [{ runs: [{ text: 'Parcels!' }] }]
    const saved = await savePptxOnto(typed, base)
    expect(saved.notice.map((n) => [n.page, n.kind])).toEqual([[0, 'smartart-shapes']])
  })

  it('a turned diagram saves as shapes, in place and on a new slide, and the save says so', async () => {
    const { doc, base } = await openedFixture()
    const turned = structuredClone(doc)
    diagramOn(turned).rotation = 30
    const page = createPage()
    page.elements.push({ ...smartArt('basic-list', 800, 400, 'Text'), rotation: 20 })
    turned.pages.push(page)
    const saved = await savePptxOnto(turned, base)
    expect(saved.notice.map((n) => [n.page, n.kind])).toEqual([
      [0, 'smartart-shapes'],
      [turned.pages.length - 1, 'smartart-shapes'],
    ])
    const slide = (await openPptx(saved.bytes)).archive.readText('ppt/slides/slide1.xml')!
    expect(slide).not.toContain('<p:graphicFrame')
  })

  it('a turned diagram in a file’s group saves as shapes there, and the save says so', async () => {
    const opened = await openPptx(fixture())
    const path = 'ppt/slides/slide1.xml'
    const { entries } = opened.archive
    // the frame in a group of the same box, beside a shape
    const grouped = opened.archive
      .readText(path)!
      .replace(/<p:graphicFrame\b[\s\S]*?<\/p:graphicFrame>/, (frame) => {
        const box = /<a:off[^>]*\/>\s*<a:ext[^>]*\/>/.exec(frame)![0]
        const child = box.replace('a:off', 'a:chOff').replace('a:ext', 'a:chExt')
        const cNv = (id: number) => `<p:cNvPr id="${id}" name="n${id}"/>`
        const shape = `<p:sp><p:nvSpPr>${cNv(991)}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>${box}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`
        return `<p:grpSp><p:nvGrpSpPr>${cNv(990)}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${box}${child}</a:xfrm></p:grpSpPr>${shape}${frame}</p:grpSp>`
      })
    entries.set(path, new TextEncoder().encode(grouped))
    const bytes = await savePptx(opened)
    const { doc, source } = await importPptx(bytes)
    const turned = structuredClone(doc)
    const outer = turned.pages[0]!.elements.find((el) => el.type === 'group')!
    const inner = outer.children.find((el) => isDiagram(el))!
    inner.rotation = 30
    const saved = await savePptxOnto(turned, { bytes, source, snapshot: doc })
    expect(saved.notice.map((n) => [n.page, n.kind])).toEqual([[0, 'smartart-shapes']])
    const xml = (await openPptx(saved.bytes)).archive.readText('ppt/slides/slide1.xml')!
    expect(xml).not.toContain('<p:graphicFrame')
    expect(xml).toContain('Parcel')
  })
})

async function openedFixture() {
  const bytes = fixture()
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: doc } }
}

const next = (
  saved: Awaited<ReturnType<typeof savePptxOnto>>,
  snapshot: Awaited<ReturnType<typeof importPptx>>['doc'],
) => ({ bytes: saved.bytes, source: saved.source, snapshot })

function diagramOn(doc: Awaited<ReturnType<typeof importPptx>>['doc']) {
  const group = doc.pages[0]!.elements.find((el) => el.type === 'group')
  if (!isDiagram(group)) throw new Error('not a diagram')
  return group
}

const textIn = (els: GroupElement['children']): TextElement | undefined =>
  els
    .map((el) => (el.type === 'group' ? textIn(el.children) : el.type === 'text' ? el : undefined))
    .find((el) => el?.text)

async function diagramParts(bytes: Uint8Array) {
  const { archive } = await openPptx(bytes)
  const paths = [...archive.entries.keys()].filter((p) => /^ppt\/diagrams\/\w+\.xml$/.test(p))
  return { paths, text: paths.map((p) => archive.readText(p)).join('') }
}

async function expectOneTypeEach(bytes: Uint8Array) {
  const { archive } = await openPptx(bytes)
  const names = [...archive.readText('[Content_Types].xml')!.matchAll(/PartName="([^"]+)"/g)].map(
    (m) => m[1]!,
  )
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
}

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
