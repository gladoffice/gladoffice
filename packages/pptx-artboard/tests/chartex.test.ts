// SPDX-License-Identifier: Apache-2.0
// Waterfall, histogram, Pareto, box and whisker and treemap charts (docs/spec/pptx-mapping.md).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createShape, type ImageElement } from '@gladoffice/artboard/model'
import { chartExSvg, parseChartEx } from '../src/chartex'
import { exportPptx, importPptx } from '../src/index'

const pts = (values: (string | number)[]) =>
  `<cx:lvl ptCount="${values.length}">${values.map((v, i) => `<cx:pt idx="${i}">${v}</cx:pt>`).join('')}</cx:lvl>`

const rects = (svg: string) =>
  [...svg.matchAll(/<rect [^>]*y="([-\d.]+)"[^>]*height="([\d.]+)"[^>]*fill="([^"]+)"/g)].map(
    (m) => ({ y: Number(m[1]), height: Number(m[2]), fill: m[3] }),
  )

function chartEx(opts: {
  layout: string
  cats?: (string | number)[][]
  values: number[][]
  layoutPr?: string
  extraSeries?: string
}): string {
  const data = opts.values
    .map(
      (v, i) =>
        `<cx:data id="${i}">${opts.cats && i === 0 ? `<cx:strDim type="cat"><cx:f>S!A</cx:f>${opts.cats.map(pts).join('')}</cx:strDim>` : ''}<cx:numDim type="val"><cx:f>S!B</cx:f>${pts(v)}</cx:numDim></cx:data>`,
    )
    .join('')
  const series = opts.values
    .map(
      (_, i) =>
        `<cx:series layoutId="${opts.layout}"><cx:tx><cx:txData><cx:v>S${i + 1}</cx:v></cx:txData></cx:tx><cx:dataId val="${i}"/>${opts.layoutPr ?? ''}</cx:series>`,
    )
    .join('')
  return `<?xml version="1.0"?><cx:chartSpace xmlns:cx="http://schemas.microsoft.com/office/drawing/2014/chartex" xmlns:a="a"><cx:chartData>${data}</cx:chartData><cx:chart><cx:title><cx:tx><cx:txData><cx:v>Sales</cx:v></cx:txData></cx:tx></cx:title><cx:plotArea><cx:plotAreaRegion>${series}${opts.extraSeries ?? ''}</cx:plotAreaRegion></cx:plotArea></cx:chart></cx:chartSpace>`
}

describe('chartex charts the renderer lacks are drawn here', () => {
  it('a waterfall runs its total and marks subtotals', () => {
    const xml = chartEx({
      layout: 'waterfall',
      cats: [['Start', 'Up', 'Down', 'End']],
      values: [[100, 30, -20, 110]],
      layoutPr: '<cx:layoutPr><cx:subtotals><cx:idx val="3"/></cx:subtotals></cx:layoutPr>',
    })
    const chart = parseChartEx(xml)!
    expect(chart).toMatchObject({ kind: 'waterfall', title: 'Sales', subtotals: [3] })
    const svg = chartExSvg(chart, 600, 400)
    expect(svg.match(/<rect /g)).toHaveLength(4)
    for (const t of ['Sales', 'Start', 'End']) expect(svg).toContain(t)
    // increase, decrease and total colours
    for (const c of ['#4472C4', '#ED7D31', '#A5A5A5']) expect(svg).toContain(c)
  })

  it('a histogram bins its values; a Pareto adds the cumulative line', () => {
    const values = [[1, 2, 2, 3, 3, 3, 4, 4, 5, 9]]
    const histogram = parseChartEx(
      chartEx({
        layout: 'clusteredColumn',
        values,
        layoutPr:
          '<cx:layoutPr><cx:binning intervalClosed="r"><cx:binCount val="4"/></cx:binning></cx:layoutPr>',
      }),
    )!
    expect(histogram).toMatchObject({ kind: 'histogram', binCount: 4 })
    expect(chartExSvg(histogram, 600, 400).match(/<rect /g)).toHaveLength(4)

    const pareto = parseChartEx(
      chartEx({
        layout: 'clusteredColumn',
        cats: [['A', 'B', 'C']],
        values: [[5, 20, 10]],
        extraSeries:
          '<cx:series layoutId="paretoLine" ownerIdx="0"><cx:axisId val="2"/></cx:series>',
      }),
    )!
    expect(pareto.kind).toBe('pareto')
    const svg = chartExSvg(pareto, 600, 400)
    expect(svg).toContain('<polyline')
    expect(svg).toContain('100%')
    // largest first
    expect(svg.indexOf('>B<')).toBeLessThan(svg.indexOf('>C<'))
  })

  it('a waterfall bar starts where the running total stands; a subtotal restarts from zero', () => {
    const svg = chartExSvg(
      parseChartEx(
        chartEx({
          layout: 'waterfall',
          cats: [['Start', 'Up', 'Down', 'Mid', 'Up2']],
          values: [[100, 30, -20, 110, 15]],
          layoutPr: '<cx:layoutPr><cx:subtotals><cx:idx val="3"/></cx:subtotals></cx:layoutPr>',
        }),
      )!,
      600,
      400,
    )
    const bars = rects(svg)
    // the first bar runs from 0 to 100, which fixes the scale
    const zero = bars[0]!.y + bars[0]!.height
    const unit = bars[0]!.height / 100
    const span = bars.map((b) => [(zero - b.y - b.height) / unit, (zero - b.y) / unit])
    const want = [
      [0, 100],
      [100, 130],
      [110, 130],
      [0, 110],
      [110, 125],
    ]
    span.forEach(([from, to], i) => {
      expect(from, `bar ${i} from`).toBeCloseTo(want[i]![0]!, 0)
      expect(to, `bar ${i} to`).toBeCloseTo(want[i]![1]!, 0)
    })
    expect(bars.map((b) => b.fill)).toEqual(['#4472C4', '#4472C4', '#ED7D31', '#A5A5A5', '#4472C4'])
  })

  it('a histogram counts each value in its right-closed bin', () => {
    const svg = chartExSvg(
      parseChartEx(
        chartEx({
          layout: 'clusteredColumn',
          values: [[1, 2, 2, 3, 3, 3, 4, 4, 5, 9]],
          layoutPr:
            '<cx:layoutPr><cx:binning intervalClosed="r"><cx:binCount val="4"/></cx:binning></cx:layoutPr>',
        }),
      )!,
      600,
      400,
    )
    const heights = rects(svg).map((b) => b.height)
    const unit = heights[0]! / 6
    expect(heights.map((h) => Math.round(h / unit))).toEqual([6, 3, 0, 1])
    for (const bin of ['[1, 3]', '(3, 5]', '(5, 7]', '(7, 9]']) expect(svg).toContain(`>${bin}<`)
  })

  it('a Pareto sorts its bars and its line climbs by the cumulative share', () => {
    const svg = chartExSvg(
      parseChartEx(
        chartEx({
          layout: 'clusteredColumn',
          cats: [['A', 'B', 'C']],
          values: [[5, 20, 10]],
          extraSeries:
            '<cx:series layoutId="paretoLine" ownerIdx="0"><cx:axisId val="2"/></cx:series>',
        }),
      )!,
      600,
      400,
    )
    const heights = rects(svg).map((b) => b.height)
    expect(heights[1]! / heights[0]!).toBeCloseTo(10 / 20, 2)
    expect(heights[2]! / heights[0]!).toBeCloseTo(5 / 20, 2)
    // the percentage axis: 0 % at the bottom of the plot, 100 % at its top
    const at = (p: string) => Number(new RegExp(`y="([\\d.]+)"[^>]*>${p}<`).exec(svg)![1])
    const plotH = at('0%') - at('100%')
    const bottom = rects(svg)[0]!.y + heights[0]!
    const points = /<polyline points="([^"]+)"/
      .exec(svg)![1]!
      .split(' ')
      .map((p) => (bottom - Number(p.split(',')[1])) / plotH)
    expect(points[0]).toBeCloseTo(20 / 35, 2)
    expect(points[1]).toBeCloseTo(30 / 35, 2)
    expect(points[2]).toBeCloseTo(1, 2)
  })

  it('a box and whisker draws quartiles, whiskers and outliers per series', () => {
    const chart = parseChartEx(
      chartEx({
        layout: 'boxWhisker',
        values: [
          [1, 2, 3, 4, 5, 6, 7, 8, 40],
          [2, 4, 6, 8],
        ],
      }),
    )!
    expect(chart.kind).toBe('boxWhisker')
    expect(chart.series).toHaveLength(2)
    const svg = chartExSvg(chart, 600, 400)
    expect(svg.match(/<rect /g)).toHaveLength(2)
    // 40 is an outlier of the first series
    expect(svg.match(/<circle /g)).toHaveLength(1)
  })

  it('a treemap tiles each group in its own colour', () => {
    const chart = parseChartEx(
      chartEx({
        layout: 'treemap',
        cats: [
          ['Apples', 'Pears', 'Kale', 'Leek'],
          ['Fruit', 'Fruit', 'Veg', 'Veg'],
        ],
        values: [[40, 20, 30, 10]],
      }),
    )!
    expect(chart.kind).toBe('treemap')
    const svg = chartExSvg(chart, 600, 400)
    expect(svg.match(/<rect /g)).toHaveLength(4)
    expect(svg.match(/#4472C4/g)).toHaveLength(2)
    expect(svg.match(/#ED7D31/g)).toHaveLength(2)
    expect(svg).toContain('Apples')
  })

  it('a treemap groups leaves by their top level in first-appearance order, sparse names included', () => {
    const chart = parseChartEx(
      chartEx({
        layout: 'treemap',
        cats: [
          ['Apples', 'Pears', 'Kale', 'Leek', 'Plums'],
          ['Fruit', '', 'Veg', '', 'Fruit'],
        ],
        values: [[40, 20, 30, 10, 15]],
      }),
    )!
    const svg = chartExSvg(chart, 600, 400)
    const fills = [...svg.matchAll(/<rect [^>]*fill="(#[0-9A-F]+)"/g)].map((m) => m[1])
    // Fruit (Apples, Pears, Plums) then Veg (Kale, Leek), each group's leaves in order
    expect(fills).toEqual(['#4472C4', '#4472C4', '#4472C4', '#ED7D31', '#ED7D31'])
    const labels = [...svg.matchAll(/fill="#FFFFFF">([^<]+)</g)].map((m) => m[1])
    expect(labels).toEqual(['Apples', 'Pears', 'Plums', 'Kale', 'Leek'])
  })

  it('funnels and unknown layouts are left to the renderer', () => {
    expect(parseChartEx(chartEx({ layout: 'funnel', values: [[1, 2]] }))).toBeNull()
    expect(parseChartEx('<nope')).toBeNull()
  })
})

describe('opening a deck with a chartex chart', () => {
  it('draws the chart where PowerPoint keeps its fallback shape', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Charts' })
    doc.pages[0]!.elements.push(createShape({ x: 100, y: 100, width: 800, height: 500 }))
    const zip = unzipSync((await exportPptx(doc)).bytes)
    zip['ppt/charts/chartEx1.xml'] = strToU8(
      chartEx({
        layout: 'waterfall',
        cats: [['Start', 'Up', 'End']],
        values: [[10, 5, 15]],
        layoutPr: '<cx:layoutPr><cx:subtotals><cx:idx val="2"/></cx:subtotals></cx:layoutPr>',
      }),
    )
    const rels = 'ppt/slides/_rels/slide1.xml.rels'
    zip[rels] = strToU8(
      strFromU8(zip[rels]!).replace(
        '</Relationships>',
        '<Relationship Id="rId90" Type="http://schemas.microsoft.com/office/2014/relationships/chartEx" Target="../charts/chartEx1.xml"/></Relationships>',
      ),
    )
    const slide = 'ppt/slides/slide1.xml'
    const frame =
      '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:cx1="http://schemas.microsoft.com/office/drawing/2015/9/8/chartex" Requires="cx1">' +
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="60" name="Waterfall"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
      '<p:xfrm><a:off x="635000" y="635000"/><a:ext cx="5080000" cy="3175000"/></p:xfrm>' +
      '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2014/chartex"><cx:chart xmlns:cx="http://schemas.microsoft.com/office/drawing/2014/chartex" r:id="rId90"/></a:graphicData></a:graphic></p:graphicFrame>' +
      '</mc:Choice><mc:Fallback><p:sp><p:nvSpPr><p:cNvPr id="60" name="Waterfall"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
      '<p:spPr><a:xfrm><a:off x="635000" y="635000"/><a:ext cx="5080000" cy="3175000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
      '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>This chart isn\'t available in your version of PowerPoint</a:t></a:r></a:p></p:txBody></p:sp></mc:Fallback></mc:AlternateContent>'
    zip[slide] = strToU8(strFromU8(zip[slide]!).replace('</p:spTree>', `${frame}</p:spTree>`))
    const { doc: back, report } = await importPptx(zipSync(zip))
    const chart = back.pages[0]!.elements.find(
      (e) => e.type === 'image' && e.name === 'Waterfall',
    ) as ImageElement
    expect(chart).toBeTruthy()
    expect(atob(chart.src.split(',')[1]!)).toContain('Start')
    expect(report.items.map((i) => i.code)).toContain('object.chart')
    // the fallback's text is not on the slide
    expect(back.pages[0]!.elements.some((e) => e.type === 'text')).toBe(false)
  })
})
