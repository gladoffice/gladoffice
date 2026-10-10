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
  setSlideTransition,
  type OpenedPptx,
  type TableElement,
} from '@gladoffice/pptx-engine'
import { compatReasons, importPptx } from '../src/index'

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
            { spid, effect: 'spin', trigger: 'onClick', durationMs: 500, delayMs: 0 },
          ])
        },
      ],
      ['morph', (o) => setSlideTransition(o.deck.slides[0]!, 'morph')],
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

  it('entrance animations import; the rest is a reason', async () => {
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
