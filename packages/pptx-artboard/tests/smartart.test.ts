// SPDX-License-Identifier: Apache-2.0
// Inserted SmartArt in PowerPoint files (docs/spec/editors.md, SmartArt).
import { describe, expect, it } from 'vitest'
import { OFFICE_LAYOUTS } from '@gladoffice/diagram-core'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createDocument,
  paragraphMarkers,
  smartArt,
  type CanvasElement,
  type GroupElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { buildRenderSlide, type GroupRenderNode } from '@gladoffice/pptx-render'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { compatReasons, exportLosses, exportPptx, importPptx, savePptxOnto } from '../src/index'
import { openPptx } from '@gladoffice/pptx-engine'

describe('SmartArt', () => {
  it('imports SmartArt drawing labels and child text from the Office fixture', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/06-smartart.pptx')),
    )
    const { doc } = await importPptx(bytes)
    const expected = [
      ['Parcel', 'Pallet', 'Cold chain', 'Freight', 'Returns'],
      [
        'People\n• 120 seasonal drivers\n• Training from 1 Nov',
        'Fleet\n• 40 rented vans\n• Night charging',
        'Hubs\n• Hamburg at full shift\n• Overflow in Bremen',
        'Customers\n• Cut-off moved to 18:00',
      ],
    ]
    const opened = await openPptx(bytes)
    expected.forEach((labels, i) => {
      const diagram = doc.pages[i]!.elements.find((el) => el.type === 'group') as GroupElement
      expect(diagram).toBeDefined()
      expect(diagram.children.filter((el) => el.type === 'shape')).toHaveLength(labels.length)
      const texts = diagram.children.filter((el): el is TextElement => el.type === 'text')
      // the child bullets are paragraph markers, not text
      expect(texts.map((el) => el.text)).toEqual(labels.map((text) => text.replaceAll('• ', '')))
      expect(texts.map((el) => paragraphMarkers(el.paragraphs ?? []).join('|'))).toEqual(
        labels.map((text) =>
          text.includes('\n')
            ? text
                .split('\n')
                .map((l) => (l.startsWith('• ') ? '•' : ''))
                .join('|')
            : '',
        ),
      )
      for (const text of texts) {
        const block = diagram.children.find(
          (el) => el.type === 'shape' && el.x === text.x && el.y === text.y,
        )
        expect(block).toMatchObject({ width: text.width, height: text.height })
      }
      const rendered = buildRenderSlide(opened.deck.slides[i]!, opened.deck.size, {
        fitWidthPx: doc.width,
      })
      const group = rendered.nodes.find((node) => node.type === 'group') as GroupRenderNode
      const renderedTexts = group.children.flatMap((node) =>
        node.type === 'shape' && node.text
          ? [node.text.lines.flatMap((line) => line.runs.map((run) => run.text)).join('')]
          : [],
      )
      expect(renderedTexts.map((text) => text.replace(/\s/g, ''))).toEqual(
        labels.map((text) => text.replace(/\s/g, '')),
      )
    })
  })

  it("a SmartArt's own background is drawn under its shapes, and its parts are saved as they were", async () => {
    const zip = unzipSync(
      new Uint8Array(
        readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/06-smartart.pptx')),
      ),
    )
    const part = 'ppt/diagrams/data1.xml'
    const fill = '<a:solidFill><a:srgbClr val="FFEECC"/></a:solidFill>'
    const xml = strFromU8(zip[part]!)
    zip[part] = strToU8(
      xml.replace(/<dgm:bg\s*\/>|<dgm:bg>.*?<\/dgm:bg>/s, `<dgm:bg>${fill}</dgm:bg>`),
    )
    expect(strFromU8(zip[part]!)).toContain(fill)
    const bytes = zipSync(zip)
    const { doc, source } = await importPptx(bytes)
    const groups = doc.pages.flatMap((p) => p.elements.filter((e) => e.type === 'group'))
    const filled = groups.filter(
      (g) => g.children[0]!.type === 'shape' && g.children[0]!.fill === '#ffeecc',
    )
    expect(filled).toHaveLength(1)
    const { width, height } = filled[0]!
    expect(filled[0]!.children[0]).toMatchObject({ x: 0, y: 0, width, height })
    const saved = await savePptxOnto(doc, { bytes, source, snapshot: structuredClone(doc) })
    const back = unzipSync(saved.bytes)
    for (const name of Object.keys(zip).filter((n) => n.startsWith('ppt/diagrams/')))
      expect(strFromU8(back[name]!), name).toBe(strFromU8(zip[name]!))
  })

  it("a SmartArt's background picture is the diagram's own, never the slide's of the same id", async () => {
    const pictures = async (owner: 'data' | 'slide') => {
      const zip = unzipSync(pictureNodeDeck('rId9', owner).bytes)
      const part = 'ppt/diagrams/data1.xml'
      const xml = strFromU8(zip[part]!)
      const fill = /<a:blipFill>.*?<\/a:blipFill>/s.exec(xml)![0]
      zip[part] = strToU8(xml.replace('<dgm:bg/>', `<dgm:bg>${fill}</dgm:bg>`))
      const { doc } = await importPptx(zipSync(zip))
      return flat(doc.pages[0]!.elements).filter((e) => e.type === 'shape' && e.fillImage).length
    }
    // the background and the node
    expect(await pictures('data')).toBe(2)
    expect(await pictures('slide')).toBe(0)
  })

  it('SmartArt child bullets are markers, saved as PowerPoint bullets', async () => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/06-smartart.pptx')),
    )
    const opened = await importPptx(bytes)
    const snapshot = structuredClone(opened.doc)
    const diagram = opened.doc.pages[1]!.elements.find((el) => el.type === 'group') as GroupElement
    const people = diagram.children.find(
      (el): el is TextElement => el.type === 'text' && el.text.startsWith('People'),
    )!
    // the centred label has no marker indent: it is centred in the whole box
    expect(people.paragraphs![0]!.marker).toMatchObject({ text: '', x: 0, indent: 0 })
    expect(people.paragraphs![1]!.marker).toMatchObject({ text: '•', x: 0, indent: 27 })
    // the user edits a child point: the diagram is saved as its shapes
    people.paragraphs![1]!.runs = [{ ...people.paragraphs![1]!.runs[0]!, text: '130 drivers' }]
    people.text = 'People\n130 drivers\nTraining from 1 Nov'
    const saved = await savePptxOnto(opened.doc, { bytes, source: opened.source, snapshot })
    expect(exportLosses(saved.notice)).toMatchObject({ lost: [], smartArtAsShapes: [2] })
    const xml = strFromU8(unzipSync(saved.bytes)['ppt/slides/slide2.xml']!)
    expect(xml).toContain('<a:t>130 drivers</a:t>')
    expect(xml).not.toMatch(/<a:t>•/)
    expect(xml).toMatch(/<a:buChar char="•"\/>(?:(?!<\/a:p>)[\s\S])*<a:t>130 drivers<\/a:t>/)
    const back = (await importPptx(saved.bytes)).doc.pages[1]!
    const flat = (els: typeof back.elements): TextElement[] =>
      els.flatMap((e) => (e.type === 'group' ? flat(e.children) : e.type === 'text' ? [e] : []))
    const again = flat(back.elements).find((e) => e.text.startsWith('People'))!
    expect(again.text).toBe('People\n130 drivers\nTraining from 1 Nov')
    expect(paragraphMarkers(again.paragraphs!)).toEqual(['', '•', '•'])
  })

  it.each([
    ['grouped with another shape is its shapes, and the save says so', false],
    ['cut and pasted on another slide is SmartArt there', true],
  ])('SmartArt %s', async (_name, pasted) => {
    const bytes = new Uint8Array(
      readFileSync(resolve(import.meta.dirname, '../../../fixtures/slides/06-smartart.pptx')),
    )
    const { doc, source } = await importPptx(bytes)
    const snapshot = structuredClone(doc)
    const [first, page] = [doc.pages[0]!, doc.pages[1]!]
    const at = page.elements.findIndex((el) => el.type === 'group')
    const [diagram] = page.elements.splice(at, 1) as [GroupElement]
    if (pasted) {
      const again = structuredClone(diagram)
      const rename = (el: GroupElement['children'][number]) => {
        el.id += '-2'
        if (el.type === 'group') el.children.forEach(rename)
      }
      rename(again)
      first.elements.push({ ...again, x: again.x + 20 })
    } else
      page.elements.push({
        ...diagram,
        id: 'both',
        x: 0,
        y: 0,
        width: doc.width,
        height: doc.height,
        children: [diagram, ...page.elements.splice(0, 1)],
      })
    const saved = await savePptxOnto(doc, { bytes, source, snapshot })
    expect(exportLosses(saved.notice)).toMatchObject({
      lost: [],
      smartArtAsShapes: pasted ? [] : [2],
    })
    const frames = [1, 2].map(
      (n) =>
        strFromU8(unzipSync(saved.bytes)[`ppt/slides/slide${n}.xml`]!).split('<dgm:relIds').length -
        1,
    )
    // the first slide has one of its own
    expect(frames).toEqual([pasted ? 2 : 1, 0])
  })

  // as SmartArt now: its drawing is the shapes and text (docs/spec/smartart.md, PowerPoint files)
  it('inserted SmartArt round-trips through PowerPoint as a group of its shapes and text', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'SmartArt' })
    doc.pages = OFFICE_LAYOUTS.map((id) => {
      const g = smartArt(id, 1100, 600, 'Step')
      g.x = 400
      g.y = 240
      return { ...createDocument({ width: 1920, height: 1080, name: '' }).pages[0]!, elements: [g] }
    })
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    expect(compatReasons(await openPptx(bytes))).toEqual([])
    const { doc: back } = await importPptx(bytes)
    back.pages.forEach((page, i) => {
      const texts = flat(page.elements).filter((e) => e.type === 'text') as TextElement[]
      const want = doc.pages[i]!.elements[0]!
      const count =
        want.type === 'group' ? want.children.filter((c) => c.type === 'text').length : 0
      expect(
        texts.map((t) => t.text),
        OFFICE_LAYOUTS[i],
      ).toEqual(Array(count).fill('Step'))
    })
  })

  it('a SmartArt node filled with a picture keeps its picture when the edited diagram saves as its shapes', async () => {
    const { bytes: original, png } = pictureNodeDeck('rId1', 'data')
    const { doc, source } = await importPptx(original)
    const snapshot = structuredClone(doc)
    const inSlide = flat(doc.pages[0]!.elements)
    const parcel = inSlide.find((e): e is TextElement => e.type === 'text' && e.text === 'Parcel')!
    // the picture is on the node the data gave it to, not on another
    expect(
      inSlide.find((e) => e.type === 'shape' && e.x === parcel.x && e.y === parcel.y),
    ).toMatchObject({ fillImage: expect.anything() })
    expect(inSlide.filter((e) => e.type === 'shape' && e.fillImage)).toHaveLength(1)
    parcel.text = `QZXV${parcel.text}`
    const run = parcel.paragraphs?.[0]?.runs[0]
    if (run) run.text = `QZXV${run.text}`
    const saved = unzipSync((await savePptxOnto(doc, { bytes: original, source, snapshot })).bytes)
    const slide = strFromU8(saved['ppt/slides/slide1.xml']!)
    expect(slide).toContain('QZXVParcel')
    // one picture is used by the slide, and it is the node's
    const rels = strFromU8(saved['ppt/slides/_rels/slide1.xml.rels']!)
    const used = [...slide.matchAll(/<a:blip\b[^>]*\br:embed="([^"]+)"/g)].map((m) => {
      const target = new RegExp(`<Relationship\\b[^>]*\\bId="${m[1]}"[^>]*>`)
        .exec(rels)?.[0]
        .match(/Target="([^"]+)"/)?.[1]
      return saved[`ppt/media/${target?.split('/').pop()}`]
    })
    expect(used).toHaveLength(1)
    expect(Buffer.from(used[0]!).equals(Buffer.from(png))).toBe(true)
  })

  it('a cropped picture of a SmartArt node fills its shape without being stretched', async () => {
    const modeWith = async (crop: string, stretch = '') => {
      const zip = unzipSync(pictureNodeDeck('rId1', 'data').bytes)
      const data = 'ppt/diagrams/data1.xml'
      zip[data] = strToU8(
        strFromU8(zip[data]!).replace(
          '<a:stretch><a:fillRect/>',
          `${crop}<a:stretch><a:fillRect${stretch}/>`,
        ),
      )
      const { doc } = await importPptx(zipSync(zip))
      const shape = flat(doc.pages[0]!.elements).find((e) => e.type === 'shape' && e.fillImage)
      return shape?.type === 'shape' && shape.fillImage?.mode
    }
    expect(await modeWith('<a:srcRect t="20000" b="20000"/>')).toBe('fill')
    expect(await modeWith('<a:srcRect/>', ' l="-20000" r="-20000"')).toBe('fill')
    expect(await modeWith('<a:srcRect/>')).toBe('stretch')
  })

  it('a point picture the data part has no relationship for is not taken from the slide', async () => {
    // the slide's own rId9 is a picture, the data part has none
    const { bytes } = pictureNodeDeck('rId9', 'slide')
    const { doc } = await importPptx(bytes)
    expect(flat(doc.pages[0]!.elements).some((e) => e.type === 'shape' && e.fillImage)).toBe(false)
  })
})

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((e) => (e.type === 'group' ? [e, ...flat(e.children)] : [e]))

/**
 * 5.9.3.7(unfinished).pptx (ISO Strict) in small: the diagram has no stored drawing, so it is
 * laid out from its data, where the first node is filled with a picture through `embed`, a
 * relationship of the data part (Strict relationship types) or, for `slide`, of the slide only
 */
function pictureNodeDeck(embed: string, owner: 'data' | 'slide') {
  const repo = resolve(import.meta.dirname, '../../..')
  const zip = unzipSync(
    new Uint8Array(readFileSync(resolve(repo, 'fixtures/slides/06-smartart.pptx'))),
  )
  const relsOf = (id: string, type: string) =>
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `<Relationship Id="${id}" Type="${type}" Target="../media/image1.png"/></Relationships>`
  const data = 'ppt/diagrams/data1.xml'
  zip[data] = strToU8(
    strFromU8(zip[data]!).replace(
      /(<dgm:pt modelId="\{54765C2C-6D18-4630-82A0-99144CE5C45B\}"><dgm:prSet phldrT="\[Text\]"\/>)<dgm:spPr\/>/,
      `$1<dgm:spPr><a:blipFill><a:blip xmlns:r="http://purl.oclc.org/ooxml/officeDocument/relationships" r:embed="${embed}"/>` +
        '<a:stretch><a:fillRect/></a:stretch></a:blipFill></dgm:spPr>',
    ),
  )
  expect(strFromU8(zip[data]!)).toContain(`r:embed="${embed}"`)
  if (owner === 'data')
    zip['ppt/diagrams/_rels/data1.xml.rels'] = strToU8(
      relsOf(embed, 'http://purl.oclc.org/ooxml/officeDocument/relationships/image'),
    )
  else {
    const slideRels = 'ppt/slides/_rels/slide1.xml.rels'
    zip[slideRels] = strToU8(
      strFromU8(zip[slideRels]!).replace(
        '</Relationships>',
        `<Relationship Id="${embed}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>`,
      ),
    )
  }
  const drawing = 'ppt/diagrams/drawing1.xml'
  zip[drawing] = strToU8(
    strFromU8(zip[drawing]!).replace(
      /<dsp:spTree>[\s\S]*<\/dsp:spTree>/,
      () =>
        '<dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/></dsp:spTree>',
    ),
  )
  const png = new Uint8Array(readFileSync(resolve(repo, 'apps/web/public/icon-192.png')))
  zip['ppt/media/image1.png'] = png
  const types = '[Content_Types].xml'
  if (!strFromU8(zip[types]!).includes('Extension="png"'))
    zip[types] = strToU8(
      strFromU8(zip[types]!).replace(
        '<Default Extension="xml"',
        '<Default Extension="png" ContentType="image/png"/><Default Extension="xml"',
      ),
    )
  return { bytes: zipSync(zip), png }
}
