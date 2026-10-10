// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addChart,
  addElement,
  addMedia,
  appendRawElements,
  addTable,
  createBlankPptx,
  elementSpid,
  mergeTableCells,
  openPptx,
  savePptx,
  setSlideAnimations,
  type OpenedPptx,
  type TableElement,
} from '@gladoffice/pptx-engine'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  createDocument,
  createImage,
  createShape,
  createText,
  type CanvasElement,
  type ImageElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { compatReasons, exportPptx, importPptx } from '../src/index'

const repo = resolve(import.meta.dirname, '../../..')
const box = { x: 914400, y: 914400, cx: 3657600, cy: 2743200 }

/** A line chart turned stacked (the engine writes only standard lines). */
function stackedLine(
  o: OpenedPptx,
  categories: string[],
  series: Array<{ name: string; values: number[] }>,
  y = box.y,
) {
  addChart(o, 0, { kind: 'line', categories, series, offset: { ...box, y } })
  for (const [path, bytes] of o.archive.entries)
    if (/^ppt\/charts\/chart\d+\.xml$/.test(path))
      o.archive.entries.set(
        path,
        Buffer.from(
          Buffer.from(bytes)
            .toString('utf8')
            .replace(
              '<c:lineChart><c:grouping val="standard"/>',
              '<c:lineChart><c:grouping val="stacked"/>',
            ),
        ),
      )
}

/** a fresh one-slide deck, changed by `build`, saved and opened again */
async function deck(build: (opened: OpenedPptx) => void) {
  const opened = await openPptx(await createBlankPptx())
  build(opened)
  return openPptx(await savePptx(opened))
}

describe('compatibility mode', () => {
  it('complex pptx offers compatibility mode', async () => {
    const png = new Uint8Array(readFileSync(resolve(repo, 'apps/web/public/icon-192.png')))
    const cases: Array<[string, (opened: OpenedPptx) => void]> = [
      [
        'chart',
        (o) =>
          // a stacked line chart is beyond the chart model
          stackedLine(
            o,
            ['A', 'B'],
            [
              { name: 'S', values: [1, 2] },
              { name: 'T', values: [30, 40] },
            ],
          ),
      ],
      [
        'smartart',
        // a real diagram frame (the engine's addSmartArt writes a plain shape group)
        (o) =>
          appendRawElements(o, 0, [
            '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="50" name="Diagram 1"/>' +
              '<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
              '<p:xfrm><a:off x="100" y="200"/><a:ext cx="4000" cy="3000"/></p:xfrm>' +
              '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram">' +
              '<dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"' +
              ' r:dm="rId91" r:lo="rId92" r:qs="rId93" r:cs="rId94"/>' +
              '</a:graphicData></a:graphic></p:graphicFrame>',
          ]),
      ],
      [
        'media',
        (o) =>
          // a clip the browser cannot play (embedded mp4 and friends import as media)
          addMedia(o, 0, {
            kind: 'video',
            bytes: new Uint8Array(64),
            ext: 'avi',
            poster: { bytes: png, ext: 'png' },
            offset: box,
          }),
      ],
      [
        'animation',
        (o) => {
          addElement(o.deck.slides[0]!, { kind: 'rect', offset: box })
          const slide = o.deck.slides[0]!
          const spid = elementSpid(slide.elements[slide.elements.length - 1]!)!
          setSlideAnimations(slide, [
            // a Play command on a shape that is no clip: nothing could play it
            { spid, effect: 'mediaPlay', trigger: 'onClick', durationMs: 0, delayMs: 0 },
          ])
        },
      ],
    ]
    // merged cells and right-to-left tables import as tables; a bevelled cell does not
    const tables = await deck((o) => {
      const table = addTable(o, 0, { rows: 2, cols: 2, offset: box })!
      mergeTableCells(o, 0, table.elementId, { kind: 'merge-right', row: 0, col: 0 })
    })
    expect(compatReasons(tables)).toEqual([])
    const table = tables.deck.slides[0]!.elements.find((e) => e.type === 'table') as TableElement
    table.rtl = true
    expect(compatReasons(tables)).toEqual([])
    table.rows[0]![0]!.bevel = { widthEmu: 76200 }
    expect(compatReasons(tables).map((r) => r.code)).toEqual(['complex-table'])
    for (const [code, build] of cases) {
      const opened = await deck(build)
      expect(
        compatReasons(opened).map((r) => r.code),
        code,
      ).toContain(code)
    }
  })

  it('the E2E chart deck needs compatibility mode', async () => {
    // fixtures/generated/chart-deck.pptx: a title and a stacked line chart; UPDATE_FIXTURES=1 rebuilds it
    const path = resolve(repo, 'fixtures/generated/chart-deck.pptx')
    if (process.env.UPDATE_FIXTURES) {
      const opened = await openPptx(await createBlankPptx())
      addElement(opened.deck.slides[0]!, {
        kind: 'textbox',
        offset: { x: 914400, y: 457200, cx: 9144000, cy: 914400 },
        paragraphs: [{ runs: [{ text: 'Quarterly numbers', fontSize: 40, fontFamily: 'Inter' }] }],
      })
      // stacked lines: beyond the chart model
      stackedLine(
        opened,
        ['Q1', 'Q2', 'Q3'],
        [
          { name: 'Sales', values: [3, 5, 4] },
          { name: 'Margin', values: [12, 18, 15] },
        ],
        1828800,
      )
      writeFileSync(path, await savePptx(opened))
    }
    const reasons = compatReasons(await openPptx(new Uint8Array(readFileSync(path))))
    expect(reasons.map((r) => r.code)).toEqual(['chart'])
  })

  it('placeholder-only deck opens in the new Slides', async () => {
    const bytes = readFileSync(
      resolve(repo, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
    )
    // a table without merged cells imports as a group: not a reason
    expect(compatReasons(await openPptx(new Uint8Array(bytes)))).toEqual([])
    const { report } = await importPptx(new Uint8Array(bytes))
    expect(report.compat).toEqual([])
  })

  it('WordArt drawn along a path or in an envelope imports; the buttons are a reason', async () => {
    const deck = async (preset: string) => {
      const doc = createDocument({ width: 1920, height: 1080 })
      doc.pages[0]!.elements.push(createText({ text: 'Art', warp: { preset } }))
      return compatReasons(await openPptx((await exportPptx(doc)).bytes))
    }
    expect(await deck('textArchUp')).toEqual([])
    for (const preset of ['textInflate', 'textChevron', 'textSlantUp', 'textCascadeDown'])
      expect(await deck(preset), preset).toEqual([])
    expect((await deck('textButton')).map((r) => r.code)).toEqual(['text-layout'])
  })

  it('entrance animations import', async () => {
    const opened = await deck((o) => {
      addElement(o.deck.slides[0]!, { kind: 'rect', offset: box, fillColor: '#FF0000' })
      addElement(o.deck.slides[0]!, {
        kind: 'ellipse',
        offset: { ...box, x: box.x * 3 },
        fillColor: '#00FF00',
      })
      const slide = o.deck.slides[0]!
      const [a, b] = slide.elements.slice(-2).map((e) => elementSpid(e)!)
      setSlideAnimations(slide, [
        { spid: a!, effect: 'fade', trigger: 'onClick', durationMs: 500, delayMs: 0 },
        {
          spid: b!,
          effect: 'flyIn',
          direction: 'left',
          trigger: 'afterPrev',
          durationMs: 400,
          delayMs: 100,
        },
      ])
    })
    expect(compatReasons(opened)).toEqual([])
    const { doc } = await importPptx(await savePptx(opened))
    const [first, second] = doc.pages[0]!.elements.slice(-2)
    expect(first!.animation).toEqual({
      effect: 'fade',
      duration: 500,
      delay: 0,
      trigger: 'click',
      order: 1,
    })
    expect(second!.animation).toEqual({
      effect: 'fly-left',
      duration: 400,
      delay: 600,
      trigger: 'click',
      order: 1,
    })
  })

  it('a chart opened in the new Slides anyway shows as a picture', async () => {
    const bytes = new Uint8Array(readFileSync(resolve(repo, 'fixtures/generated/chart-deck.pptx')))
    const { doc, report } = await importPptx(bytes)
    expect(report.compat.map((r) => r.code)).toEqual(['chart'])
    const chart = doc.pages[0]!.elements.find((e) => e.type === 'image')
    expect(chart).toBeTruthy()
    const src = (chart as { src: string }).src
    expect(src).toMatch(/^data:image\/svg\+xml;base64,/)
    const svg = Buffer.from(src.split(',')[1]!, 'base64').toString()
    // the two lines, the category labels, nothing that could run
    expect(svg.match(/<polyline /g)!.length).toBeGreaterThanOrEqual(2)
    expect(svg).toContain('>Q2<')
    expect(svg).not.toMatch(/<script|on\w+=/i)
    expect(report.items.find((i) => i.code === 'object.chart')?.severity).toBe('approx')
  })
})

describe('emphasis and exit effects', () => {
  it('emphasis and exit effects round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Effects' })
    const box = createShape({ x: 100, y: 100, width: 300, height: 200 })
    box.animation = { effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0 }
    box.animations = [
      { effect: 'pulse', duration: 500, delay: 0, trigger: 'click', order: 1 },
      { effect: 'fly-out-left', duration: 500, delay: 0, trigger: 'click', order: 2 },
      { effect: 'shrink-turn', duration: 500, delay: 0, trigger: 'click', order: 3 },
    ]
    doc.pages[0]!.elements.push(box)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const opened = await openPptx(bytes)
    expect(compatReasons(opened)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    const el = back.pages[0]!.elements.at(-1)!
    expect([el.animation, ...(el.animations ?? [])].map((a) => a!.effect)).toEqual([
      'fade',
      'pulse',
      'fly-out-left',
      'shrink-turn',
    ])
    expect(el.animations!.map((a) => [a.trigger, a.order])).toEqual([
      ['click', 1],
      ['click', 2],
      ['click', 3],
    ])
  })
})

describe('OLE objects', () => {
  it('an OLE object shows its preview picture in the new Slides', async () => {
    const png = `data:image/png;base64,${readFileSync(resolve(repo, 'apps/web/public/icon-192.png')).toString('base64')}`
    const doc = createDocument({ width: 1920, height: 1080, name: 'Objects' })
    doc.pages[0]!.elements.push(createImage({ src: png, x: 100, y: 100, width: 400, height: 400 }))
    const zip = unzipSync((await exportPptx(doc)).bytes)
    const name = 'ppt/slides/slide1.xml'
    const xml = strFromU8(zip[name]!)
    const rid = /r:embed="(rId\d+)"/.exec(xml)![1]
    const frame =
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="40" name="Worksheet"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
      '<p:xfrm><a:off x="635000" y="635000"/><a:ext cx="2540000" cy="2540000"/></p:xfrm>' +
      '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">' +
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
      '<mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v"><p:oleObj spid="_x0000_s1026" name="Worksheet" r:id="rId99" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/></p:oleObj></mc:Choice>' +
      `<mc:Fallback><p:oleObj name="Worksheet" r:id="rId99" imgW="914400" imgH="914400" progId="Excel.Sheet.12"><p:embed/><p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
      '<p:spPr><a:xfrm><a:off x="635000" y="635000"/><a:ext cx="2540000" cy="2540000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></mc:Fallback>' +
      '</mc:AlternateContent></a:graphicData></a:graphic></p:graphicFrame>'
    zip[name] = strToU8(xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/, frame))
    const bytes = zipSync(zip)
    expect(compatReasons(await openPptx(bytes))).toEqual([])
    const { doc: back, report } = await importPptx(bytes)
    const pic = back.pages[0]!.elements.find((e) => e.type === 'image') as ImageElement
    expect(pic.src).toBe(png)
    expect(report.items.map((i) => i.code)).toContain('object.ole')
  })
})

describe('motion paths', () => {
  it('motion paths round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Paths' })
    const box = createShape({ x: 100, y: 100, width: 200, height: 200 })
    box.animation = {
      effect: 'path',
      path: 'M0 0 L480 270',
      duration: 1000,
      delay: 0,
      trigger: 'click',
      order: 1,
    }
    doc.pages[0]!.elements.push(box)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const opened = await openPptx(bytes)
    expect(compatReasons(opened)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    const a = back.pages[0]!.elements.at(-1)!.animation!
    expect(a.effect).toBe('path')
    expect(a.path).toBe('M0 0 L480 270')
  })
})

describe('By Paragraph builds', () => {
  it('paragraph builds round-trip through PowerPoint', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Builds' })
    const box = createText({ text: 'One\nTwo\n\nThree', x: 100, y: 100, width: 800 })
    box.animation = {
      effect: 'fly-up',
      duration: 600,
      delay: 0,
      trigger: 'click',
      order: 1,
      byParagraph: true,
    }
    const after = createShape({ x: 1000, y: 100, width: 200, height: 200 })
    after.animation = { effect: 'fade', duration: 500, delay: 0, trigger: 'click', order: 2 }
    doc.pages[0]!.elements.push(box, after)
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const xml = strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']!)
    expect(xml).toContain('build="p"')
    // one effect per non-empty paragraph (each of its behaviours targets the paragraph)
    expect([...new Set([...xml.matchAll(/<p:pRg st="(\d+)"/g)].map((m) => m[1]))]).toEqual([
      '0',
      '1',
      '3',
    ])
    const opened = await openPptx(bytes)
    expect(compatReasons(opened)).toEqual([])
    const { doc: back } = await importPptx(bytes)
    const [text, shape] = back.pages[0]!.elements.slice(-2) as [TextElement, CanvasElement]
    expect(text.type).toBe('text')
    expect(text.animation).toMatchObject({ effect: 'fly-up', trigger: 'click', byParagraph: true })
    expect(text.animations).toBeUndefined()
    // the next effect still comes after the build's clicks
    expect(shape.animation!.order).toBeGreaterThan(text.animation!.order)
  })
})
