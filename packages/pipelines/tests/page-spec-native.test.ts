// SPDX-License-Identifier: Apache-2.0
/**
 * Native chart and table elements of the page spec (docs/spec/agent-editors.md, Slides
 * charts and tables for outside agents): built by the slides ops, so the slide holds a real
 * PowerPoint chart and table, read back here from the reopened bytes.
 */
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { openPptx, type ChartElement, type TableElement } from '@gladoffice/pptx-engine'
import { buildPagePptx, parsePageSpecObject } from '../src/slides/page-spec'
import { buildDeckPptx, parseDeckSpec } from '../src/slides/deck-spec'
import { offPaletteColors, pageText } from '../src/slides/stage-check'

const deps = { fetchImage: async () => null }

const title = {
  type: 'text',
  x: 80,
  y: 40,
  w: 800,
  h: 60,
  paragraphs: [{ runs: [{ text: 'Traction', sizePt: 36 }] }],
}

const chart = {
  type: 'chart',
  kind: 'bar',
  x: 80,
  y: 140,
  w: 720,
  h: 460,
  title: 'Installs per quarter',
  categories: ['Q1', 'Q2', 'Q3', 'Q4'],
  series: [{ name: 'Installs', values: [40, 85, 150, 260] }],
  dataLabels: true,
  sizePt: 16,
  color: '#16302B',
  colors: ['#E07A3F'],
}

const table = {
  type: 'table',
  x: 80,
  y: 140,
  w: 800,
  h: 200,
  rows: [
    ['Plan', 'Price', 'Seats'],
    ['Basic', '$10', 1],
    ['Team', '$40', 10],
  ],
  colWidths: [400, 200, 200],
  headerFill: '#16302B',
  headerColor: '#FFFFFF',
  borderColor: '#D0D7DE',
  sizePt: 16,
}

function parse(elements: unknown[]) {
  return parsePageSpecObject({ elements }, 1280, 720)
}

async function build(elements: unknown[]) {
  const r = parse(elements)
  if (!r.ok) throw new Error(r.error)
  const built = await buildPagePptx(r.spec, deps)
  const opened = await openPptx(built.bytes)
  return { opened, bytes: built.bytes, warnings: r.warnings }
}

describe('page spec charts and tables', () => {
  it('a chart page spec builds a native chart slides read lists', async () => {
    const { opened, bytes, warnings } = await build([title, chart])
    expect(warnings).toEqual([])
    const el = opened.deck.slides[0]!.elements.find((e) => e.type === 'chart') as ChartElement
    expect(el).toBeTruthy()
    expect(el.chart.categories).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
    expect(el.chart.series[0]!.values).toEqual([40, 85, 150, 260])
    expect(el.chart.title).toBe('Installs per quarter')
    // one series of a column chart: no legend unless asked; labels and text size as given
    expect(el.chart.legendPos ?? null).toBeNull()
    expect(el.chart.dataLabels || el.chart.series[0]!.dataLabels).toBeTruthy()
    expect(el.chart.defaultTextPt).toBe(16)
    expect(el.chart.defaultTextColor?.toUpperCase()).toBe('#16302B')
    // px on the 1280 canvas: 1 px = 9525 EMU
    expect(el.transform.offset).toMatchObject({ x: 80 * 9525, y: 140 * 9525, cx: 720 * 9525 })
    const zip = await JSZip.loadAsync(bytes)
    expect(Object.keys(zip.files).some((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f))).toBe(true)
  })

  it('a deck keeps the charts of every page, not only the first', async () => {
    const parsed = parseDeckSpec(
      JSON.stringify({
        pages: [{ elements: [title, table] }, { elements: [title, chart] }, { elements: [chart] }],
      }),
    )
    if (!parsed.ok) throw new Error(parsed.error)
    const built = await buildDeckPptx(parsed.spec, deps)
    const opened = await openPptx(built.bytes)
    const types = opened.deck.slides.map((s) => s.elements.map((e) => e.type))
    expect(types[0]).toContain('table')
    expect(types[1]).toContain('chart')
    expect(types[2]).toContain('chart')
    const zip = await JSZip.loadAsync(built.bytes)
    expect(
      Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f)),
    ).toHaveLength(2)
    const second = opened.deck.slides[2]!.elements.find((e) => e.type === 'chart') as ChartElement
    expect(second.chart.series[0]!.values).toEqual([40, 85, 150, 260])
  })

  it('a table page spec builds a native table with its cell text', async () => {
    const { opened } = await build([title, table])
    const el = opened.deck.slides[0]!.elements.find((e) => e.type === 'table') as TableElement
    expect(el).toBeTruthy()
    expect(el.rows).toHaveLength(3)
    const cellText = (r: number, c: number) =>
      el.rows[r]![c]!.text!.paragraphs.flatMap((p) => p.runs.map((x) => x.text)).join('')
    expect(cellText(0, 0)).toBe('Plan')
    expect(cellText(2, 2)).toBe('10')
    const head = el.rows[0]![0]!.text!.paragraphs[0]!.runs[0]!
    expect(head.bold).toBe(true)
    expect(head.fontSize).toBe(16)
    expect(head.color?.toUpperCase()).toBe('#FFFFFF')
    // column widths are relative px scaled to the 800 px frame
    expect(el.colWidths[0]).toBe(400 * 9525)
  })

  it('an unknown element type refuses the page and names the types', () => {
    const r = parse([title, { type: 'connector', x: 0, y: 0, w: 10, h: 10 }])
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toContain('element 1')
    expect(r.error).toContain('"connector"')
    expect(r.error).toContain('chart')
    expect(r.error).toContain('addConnector')
  })

  it('a chart whose series does not match its categories refuses the page', () => {
    const r = parse([{ ...chart, series: [{ name: 'Installs', values: [1, 2] }] }])
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.error).toMatch(/element 0: .*2 values for 4 categories/)
    const ragged = parse([{ ...table, rows: [['a', 'b'], ['c']] }])
    expect(ragged.ok).toBe(false)
    const preset = parse([{ ...table, style: 'neon' }])
    expect(preset.ok).toBe(false)
    if (!preset.ok) expect(preset.error).toContain('lightGrid')
  })

  it('warns about a field a chart or table does not take', () => {
    const r = parse([{ ...chart, gapWidth: 50 }])
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.warnings.join(' ')).toMatch(/unknown field "gapWidth".*gapWidthPct/)
  })

  it('a chart takes its colours under every name, number formats, the gap and hidden axes', async () => {
    const { colors, ...plain } = chart
    for (const name of ['colors', 'colorScheme', 'palette', 'seriesColors']) {
      const { opened, warnings } = await build([{ ...plain, [name]: colors }])
      expect(warnings).toEqual([])
      const el = opened.deck.slides[0]!.elements[0] as ChartElement
      expect(el.chart.series[0]!.color?.toUpperCase()).toBe('#E07A3F')
    }
    const styled = { gapWidthPct: 40, dataLabelFmt: '0%', valAxisFmt: '#,##0', valAxisHidden: true }
    const { opened } = await build([{ ...chart, ...styled }])
    expect((opened.deck.slides[0]!.elements[0] as ChartElement).chart).toMatchObject({
      gapWidthPct: 40,
      dataLabelFmt: '0%',
      valAxis: { numFmt: '#,##0', hidden: true },
    })
    expect(parse([{ ...chart, colors: 'red' }]).ok).toBe(false)
    expect(parse([{ ...chart, gapWidthPct: 900 }]).ok).toBe(false)
  })

  it('a table takes cell padding and a vertical place for its text', async () => {
    const { opened } = await build([{ ...table, padding: 10, valign: 'middle' }])
    const el = opened.deck.slides[0]!.elements[0] as TableElement
    const cell = el.rows[1]![1]!
    expect(JSON.stringify(cell)).toContain('95250')
    expect(JSON.stringify(cell)).toContain('"anchor":"middle"')
  })

  it('every element takes a name ops find it by', async () => {
    const { opened } = await build([
      { ...title, name: 'Headline' },
      { type: 'shape', shape: 'rect', x: 0, y: 0, w: 9, h: 9, fill: '#112233', name: 'Bar' },
      { ...chart, name: 'Installs' },
      title,
      { ...table, name: 'Plans' },
    ])
    const names = opened.deck.slides[0]!.elements.map((e) => e.name)
    expect(names.filter((_, i) => i !== 3)).toEqual(['Headline', 'Bar', 'Installs', 'Plans'])
  })

  it('a deck build refuses the whole deck when one page has an unknown element', () => {
    const r = parseDeckSpec(
      JSON.stringify({
        pages: [
          { elements: [title] },
          { elements: [title, { type: 'diagram', x: 0, y: 0, w: 9, h: 9 }] },
        ],
      }),
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/page 1: element 1: unknown type "diagram"/)
  })

  it('chart and table colours count in the palette check', () => {
    const r = parse([chart, table])
    if (!r.ok) throw new Error(r.error)
    const off = offPaletteColors(r.spec, new Set(['#16302B']))
    expect(off).toEqual(expect.arrayContaining(['#E07A3F', '#D0D7DE']))
    expect(off).not.toContain('#16302B')
    const text = pageText(r.spec)
    expect(text).toContain('Installs per quarter')
    expect(text).toContain('Basic')
  })
})
