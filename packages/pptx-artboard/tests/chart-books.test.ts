// SPDX-License-Identifier: Apache-2.0
// The workbook of a chart goes where the chart goes (docs/spec/pptx-mapping.md, Chart workbooks).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  uid,
  type ArtboardDocument,
  type CanvasElement,
  type ChartElement,
  type Page,
} from '@gladoffice/artboard/model'
import {
  addChart,
  addElement,
  createBlankPptx,
  insertBlankSlide,
  openPptx,
  resolveTarget,
  savePptx,
} from '@gladoffice/pptx-engine'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import { clonePageWithNewIds } from '@gladoffice/artboard/utils/resize'
import { slideObjects } from '../src/carried'
import { chartToSvg } from '../src/chart'
import { exportLosses, exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'

const offset = { x: 914400, y: 914400, cx: 3657600, cy: 2743200 }
const TITLES = ['Alpha', 'Beta', 'Gamma']

/** a workbook with a formula under its data and a second sheet, both naming `title` */
function ownBook(book: Uint8Array, title: string) {
  const zip = unzipSync(book)
  const edit = (path: string, from: string, to: string) => {
    const text = strFromU8(zip[path]!)
    expect(text).toContain(from)
    zip[path] = strToU8(text.replace(from, () => to + from))
  }
  edit(
    'xl/worksheets/sheet1.xml',
    '</sheetData>',
    `<row r="9"><c r="A9"><f>SUM(B2:B3)&amp;"${title}"</f></c></row>`,
  )
  edit('xl/workbook.xml', '</sheets>', '<sheet name="Notes" sheetId="9" r:id="rId99"/>')
  edit(
    'xl/_rels/workbook.xml.rels',
    '</Relationships>',
    '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet9.xml"/>',
  )
  edit(
    '[Content_Types].xml',
    '</Types>',
    '<Override PartName="/xl/worksheets/sheet9.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
  )
  zip['xl/worksheets/sheet9.xml'] = strToU8(
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Notes of ${title}</t></is></c></row></sheetData></worksheet>`,
  )
  return zipSync(zip)
}

/** the charts of a file, slide by slide: title, first value, and what their workbooks say of both */
async function chartsOf(bytes: Uint8Array) {
  const { deck, archive } = await openPptx(bytes)
  return deck.slides.map((slide) =>
    [...archive.readText(slide.path)!.matchAll(/<c:chart\b[^>]*r:id="([^"]+)"/g)]
      .map(([, id]) => {
        const part = resolveTarget(slide.path, archive.readRels(slide.path).get(id!)!.target)
        const xml = archive.readText(part)!
        const title = /<c:title>[\s\S]*?<a:t>([^<]*)/.exec(xml)![1]!
        const rel = /<c:externalData\b[^>]*r:id="([^"]+)"/.exec(xml)![1]!
        const book = resolveTarget(part, archive.readRels(part).get(rel)!.target)
        const zip = unzipSync(archive.entries.get(book)!)
        const text = (path: string) => (zip[path] ? strFromU8(zip[path]) : '')
        const data = text('xl/worksheets/sheet1.xml')
        return [
          title,
          /<c:val>[\s\S]*?<c:v>([^<]*)/.exec(xml)![1],
          /r="B2"[^>]*><v>([^<]*)/.exec(data)?.[1],
          /<f>SUM\(B2:B3\)&amp;"(\w+)"/.exec(data)?.[1],
          /Notes of (\w+)/.exec(text('xl/worksheets/sheet9.xml'))?.[1],
        ].join(' ')
      })
      .sort(),
  )
}

const chartsIn = (els: CanvasElement[]): ChartElement[] =>
  els.flatMap((el) =>
    el.type === 'chart' ? [el] : el.type === 'group' ? chartsIn(el.children) : [],
  )
/** A new chart, which has a workbook of its values only; its title says that it is one */
const newChart = (like: ChartElement): ChartElement => ({
  ...structuredClone(like),
  id: uid(),
  extensions: undefined,
  chart: { ...structuredClone(like.chart), title: `New ${uid()}` },
})
/** what `chartsOf` says when every chart has its own workbook */
const expected = (doc: ArtboardDocument) =>
  doc.pages.map((page) =>
    chartsIn(page.elements)
      .map(({ chart }) => {
        const value = chart.series[0]!.values[0]
        const own = chart.title!.startsWith('New ') ? undefined : chart.title
        return [chart.title, value, value, own, own].join(' ')
      })
      .sort(),
  )

/** two slides, three charts with a workbook of their own each, and a box */
async function deck(): Promise<Uint8Array> {
  const opened = await openPptx(await createBlankPptx())
  insertBlankSlide(opened, 0)
  for (const [i, title] of TITLES.entries())
    addChart(opened, i === 2 ? 1 : 0, {
      kind: 'bar',
      title,
      categories: ['Q1', 'Q2'],
      series: [{ name: 'North', values: [i + 1, 5] }],
      offset,
    })
  addElement(opened.deck.slides[0]!, { kind: 'rect', offset })
  const zip = unzipSync(await savePptx(opened))
  for (const path of Object.keys(zip).filter((p) => /^ppt\/charts\/chart\d+\.xml$/.test(p))) {
    const title = TITLES.find((t) => strFromU8(zip[path]!).includes(`<a:t>${t}<`))!
    const rels = strFromU8(zip[path.replace('charts/', 'charts/_rels/') + '.rels']!)
    const book = `ppt/embeddings/${/embeddings\/([^"]+\.xlsx)/.exec(rels)![1]}`
    zip[book] = ownBook(zip[book]!, title)
  }
  return zipSync(zip)
}
async function open(bytes: Uint8Array) {
  const { doc, source } = await importPptx(bytes)
  return { doc, base: { bytes, source, snapshot: structuredClone(doc) } satisfies PptxBase }
}
function copyOf(el: CanvasElement): CanvasElement {
  const copy = { ...structuredClone(el), id: uid() }
  if (copy.type === 'group') copy.children = copy.children.map(copyOf)
  return copy
}

type Pick = <T>(list: T[]) => T | undefined
const MOVES: Record<string, (doc: ArtboardDocument, pick: Pick) => void> = {
  group({ pages }, pick) {
    const page = pick(pages)!
    const parts = page.elements.splice(0, 2)
    if (parts.length < 2) return void page.elements.unshift(...parts)
    const x = Math.min(...parts.map((e) => e.x))
    const y = Math.min(...parts.map((e) => e.y))
    const width = Math.max(...parts.map((e) => e.x + e.width)) - x
    const height = Math.max(...parts.map((e) => e.y + e.height)) - y
    const children = parts.map((e) => ({ ...e, x: e.x - x, y: e.y - y }))
    page.elements.push({
      ...{ id: uid(), type: 'group', x, y, width, height, rotation: 0, opacity: 1 },
      children,
    } as CanvasElement)
  },
  ungroup({ pages }, pick) {
    const page = pick(pages.filter((p) => p.elements.some((e) => e.type === 'group')))
    const at = page?.elements.findIndex((e) => e.type === 'group') ?? -1
    const group = page?.elements[at]
    if (group?.type !== 'group') return
    const children = group.children.map((c) => ({ ...c, x: c.x + group.x, y: c.y + group.y }))
    page!.elements.splice(at, 1, ...children)
  },
  swap({ pages }, pick) {
    const lists: CanvasElement[][] = pages.flatMap((p) => [
      p.elements,
      ...p.elements.flatMap((e) => (e.type === 'group' ? [e.children] : [])),
    ])
    pick(lists)!.reverse()
  },
  duplicate({ pages }, pick) {
    const page = pick(pages)!
    const el = pick(page.elements)
    if (el && page.elements.length < 6) page.elements.push({ ...copyOf(el), x: el.x + 20 })
  },
  'other slide'({ pages }, pick) {
    const page = pick(pages)!
    const el = pick(page.elements)
    if (!el) return
    page.elements.splice(page.elements.indexOf(el), 1)
    pages[1 - pages.indexOf(page)]!.elements.push(el)
  },
  exchange({ pages }, pick) {
    const [a, b] = pages.map((p) => pick(p.elements))
    if (!a || !b) return
    pages[0]!.elements.splice(pages[0]!.elements.indexOf(a), 1, b)
    pages[1]!.elements.splice(pages[1]!.elements.indexOf(b), 1, a)
  },
  'move one, add a new one'({ pages }, pick) {
    const page = pick(pages)!
    const el = pick(page.elements.filter((e) => e.type === 'chart'))
    const other = pages[1 - pages.indexOf(page)]!
    if (!el || other.elements.length > 5) return
    page.elements.splice(page.elements.indexOf(el), 1, newChart(el))
    other.elements.push(el)
  },
  value({ pages }, pick) {
    const el = pick(pages.flatMap((p: Page) => chartsIn(p.elements)))
    if (el) el.chart.series[0]!.values[0]! += 10
  },
}

it('whatever is moved, grouped, copied or undone, each chart has its own workbook', async () => {
  const original = await deck()
  expect(await chartsOf(original)).toEqual(expected((await open(original)).doc))
  for (let seed = 1; seed <= 12; seed++) {
    let state = seed
    const random = (n: number) => {
      state = (state * 48271) % 0x7fffffff
      return state % n
    }
    const pick: Pick = (list) => list[random(list.length || 1)]
    let { doc, base } = await open(original)
    let undo: ArtboardDocument[] = []
    const played = [`seed ${seed}`]
    for (let step = 0; step < 12; step++) {
      const move = pick([...Object.keys(MOVES), 'undo', 'open'])!
      played.push(move)
      if (move === 'undo') doc = undo.pop() ?? doc
      else if (move === 'open') {
        ;({ doc, base } = await open(base.bytes))
        undo = []
      } else {
        undo.push(structuredClone(doc))
        MOVES[move]!(doc, pick)
      }
      // some moves are saved together
      if (random(3) === 0) continue
      const saved = await savePptxOnto(structuredClone(doc), base)
      expect(await chartsOf(saved.bytes), played.join(', ')).toEqual(expected(doc))
      expect(exportLosses(saved.notice).workbooks, played.join(', ')).toBe(0)
      base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    }
  }
}, 120_000)

function savedChartXml(bytes: Uint8Array) {
  const zip = unzipSync(bytes)
  const parts = Object.keys(zip).filter((p) => /^ppt\/charts\/chart\d+\.xml$/.test(p))
  expect(parts).toHaveLength(1)
  return strFromU8(zip[parts[0]!]!)
}

async function shareChart(numberFormat?: string) {
  const deck = await openPptx(await createBlankPptx())
  addChart(deck, 0, {
    kind: 'bar',
    offset,
    dataLabels: true,
    numberFormat,
    categories: ['A'],
    series: [{ name: 'Share', values: [0.29] }],
  })
  return savePptx(deck)
}

it('a cleared value stays blank in the chart and its copy through .glad and PowerPoint', async () => {
  const { doc, base } = await open(await shareChart())
  const page = doc.pages[0]!
  const chart = chartsIn(page.elements)[0]!
  chart.chart.series[0]!.values[0] = null
  page.elements.push(copyOf(chart))
  const { bytes } = await savePptxOnto(await readGlad(await writeGlad(doc)), base)
  const zip = unzipSync(bytes)
  const charts = Object.keys(zip).filter((p) => /^ppt\/charts\/chart\d+\.xml$/.test(p))
  const books = Object.keys(zip).filter((p) => p.endsWith('.xlsx'))
  expect(charts).toHaveLength(2)
  expect(books).toHaveLength(2)
  for (const path of charts) {
    const val = strFromU8(zip[path]!).split('<c:val>')[1]!.split('</c:val>')[0]
    expect(val).toContain('<c:ptCount val="1"')
    expect(val).not.toContain('<c:pt ')
  }
  for (const path of books) {
    const sheet = strFromU8(unzipSync(zip[path]!)['xl/worksheets/sheet1.xml']!)
    expect(sheet).not.toMatch(/r="B2"[^>]*><v>/)
  }
})

it('a title edit keeps percent labels and value ticks', async () => {
  const zip = unzipSync(await shareChart('0%'))
  const part = 'ppt/charts/chart1.xml'
  zip[part] = strToU8(
    strFromU8(zip[part]!).replace(
      'formatCode="0%" sourceLinked="0"',
      'formatCode="0.0%" sourceLinked="1"',
    ),
  )
  const { doc, base } = await open(zipSync(zip))
  const { chart } = chartsIn(doc.pages[0]!.elements)[0]!
  const formats = { dataLabelFmt: '0.0%', valAxisFmt: '0%' }
  expect(chart).toMatchObject(formats)
  const svg = chartToSvg(chart, 800, 500)
  expect(svg).toContain('>29.0%<')
  expect(svg).toMatch(/>\d+%</)
  chart.title = 'Share'
  const { bytes } = await savePptxOnto(doc, base)
  const xml = savedChartXml(bytes)
  expect(xml).toContain('formatCode="0.0%" sourceLinked="0"')
  expect(xml).toContain('formatCode="0%" sourceLinked="0"')
  const reopened = await open(bytes)
  expect(chartsIn(reopened.doc.pages[0]!.elements)[0]!.chart).toMatchObject({
    ...formats,
    title: 'Share',
  })
})

it('a chart without formats keeps plain values', async () => {
  const { doc, base } = await open(await shareChart())
  const { chart } = chartsIn(doc.pages[0]!.elements)[0]!
  expect(chartToSvg(chart, 800, 500)).toContain('>0.29<')
  chart.title = 'Share'
  const { bytes } = await savePptxOnto(doc, base)
  expect(savedChartXml(bytes)).not.toContain('<c:numFmt')
})

it('new values and names leave all else of a chart as the file has it, with its workbook or without', async () => {
  const zip = unzipSync(await deck())
  const parts = Object.keys(zip).filter((p) => /^ppt\/charts\/chart\d+\.xml$/.test(p))
  const labels =
    '<c:dLbls><c:numFmt formatCode="0%" sourceLinked="0"/><c:showVal val="1"/></c:dLbls>'
  for (const part of parts)
    zip[part] = strToU8(
      strFromU8(zip[part]!)
        .replace('<c:cat>', () => `${labels}<c:cat>`)
        .replace('<c:formatCode>General<', '<c:formatCode>0.0<')
        .replace('<c:axId', '<c:gapWidth val="75"/><c:axId')
        .replace('<c:crossAx', '<c:majorTickMark val="none"/><c:crossAx'),
    )
  // the third chart's workbook is a file elsewhere, as in a deck with linked charts
  const linked = parts.find((p) => strFromU8(zip[p]!).includes('<a:t>Gamma<'))!
  const rels = `${linked.replace('charts/', 'charts/_rels/')}.rels`
  zip[rels] = strToU8(
    strFromU8(zip[rels]!).replace(
      /Target="[^"]*embeddings[^"]*"/,
      'Target="file:///C:/plan.xlsx" TargetMode="External"',
    ),
  )
  const { doc, base } = await open(zipSync(zip))
  const charts = doc.pages.flatMap((p) => chartsIn(p.elements))
  expect(charts).toHaveLength(3)
  for (const { chart } of charts) {
    chart.series[0]!.values[1] = 0.31
    chart.series[0]!.name = 'South & <East>'
  }
  const saved = await savePptxOnto(doc, base)
  const after = unzipSync(saved.bytes)
  for (const part of parts)
    expect(strFromU8(after[part]!)).toBe(
      strFromU8(zip[part]!)
        .replace('<c:v>5</c:v>', '<c:v>0.31</c:v>')
        .replace('<c:v>North</c:v>', '<c:v>South &amp; &lt;East&gt;</c:v>'),
    )
  for (const n of [1, 2]) {
    const slide = `ppt/slides/slide${n}.xml`
    expect(strFromU8(after[slide]!)).toBe(strFromU8(zip[slide]!))
  }
  expect(exportLosses(saved.notice).workbooks).toBe(1)
  const back = (await open(saved.bytes)).doc.pages.flatMap((p) => chartsIn(p.elements))
  expect(back.map((el) => el.chart.series)).toEqual(charts.map((el) => el.chart.series))
  // a value on an edited copy leaves the first one's part alone
  const next = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
  const [first] = chartsIn(doc.pages[0]!.elements)
  doc.pages.push({ ...structuredClone(doc.pages[0]!), id: uid() })
  for (const el of doc.pages.at(-1)!.elements) el.id = uid()
  chartsIn(doc.pages.at(-1)!.elements)[0]!.chart.series[0]!.values[0] = 77
  const again = (await open((await savePptxOnto(doc, next)).bytes)).doc.pages
  const values = [again[0]!, again.at(-1)!].map(
    (p) => chartsIn(p.elements)[0]!.chart.series[0]!.values,
  )
  expect(values).toEqual([first!.chart.series[0]!.values, [77, 0.31]])
})

it.each<[string, (chart: ChartElement['chart']) => void]>([
  ['category names', (chart) => chart.categories.fill('')],
  ['series names', (chart) => (chart.series[0]!.name = '')],
  ['values', (chart) => chart.series[0]!.values.fill(null)],
])('cleared %s of a chart stay cleared, and typed again keep its look', async (_what, clear) => {
  const zip = unzipSync(await deck())
  for (const part of Object.keys(zip).filter((p) => /^ppt\/charts\/chart\d+\.xml$/.test(p)))
    zip[part] = strToU8(
      strFromU8(zip[part]!).replace('<c:axId', () => '<c:gapWidth val="75"/><c:axId'),
    )
  const first = await open(zipSync(zip))
  const [el] = chartsIn(first.doc.pages[0]!.elements)
  const was = structuredClone(el!.chart)
  clear(el!.chart)
  const { bytes, notice } = await savePptxOnto(first.doc, first.base)
  expect(exportLosses(notice).workbooks ?? 0).toBe(0)
  const second = await open(bytes)
  const [back] = chartsIn(second.doc.pages[0]!.elements)
  expect(back!.chart).toEqual(el!.chart)
  back!.chart = was
  const again = unzipSync((await savePptxOnto(second.doc, second.base)).bytes)
  for (const part of Object.keys(zip).filter((p) => /^ppt\/charts\/chart\d+\.xml$/.test(p)))
    expect(strFromU8(again[part]!)).toBe(strFromU8(zip[part]!))
})

/** the third chart's workbook, whose first value is a formula */
async function formulaDeck() {
  const zip = unzipSync(await deck())
  const [path, book] = Object.entries(zip).find(
    ([p, part]) =>
      p.endsWith('.xlsx') &&
      strFromU8(unzipSync(part)['xl/worksheets/sheet9.xml']!).includes('Gamma'),
  )!
  const parts = unzipSync(book)
  const sheet = 'xl/worksheets/sheet1.xml'
  parts[sheet] = strToU8(
    strFromU8(parts[sheet]!).replace(/(<c r="B2"[^>]*>)<v>3</, '$1<f>B3-2</f><v>3<'),
  )
  expect(strFromU8(parts[sheet]!)).toContain('<f>B3-2</f>')
  zip[path] = zipSync(parts)
  return { zip, book: zip[path] }
}

type Chart = ChartElement['chart']
it.each<[string, (chart: Chart) => void]>([
  ['a value', (chart) => (chart.series[0]!.values[0] = 40)],
  ['a series and a category more', (chart) => addRow(chart)],
  ['no series but another', (chart) => (chart.series = [{ name: 'New', values: [1] }])],
])('after %s, a save and Undo, a chart has the workbook of the file again', async (_what, edit) => {
  const { zip, book } = await formulaDeck()
  const opened = await open(zipSync(zip))
  const { doc } = opened
  let { base } = opened
  const el = () => chartsIn(doc.pages[1]!.elements)[0]!
  const save = async () => {
    const saved = await savePptxOnto(structuredClone(doc), base)
    expect(exportLosses(saved.notice).workbooks ?? 0).toBe(0)
    base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    return Object.values(unzipSync(saved.bytes)).filter(
      (part) => part.length === book.length && part.every((byte, i) => byte === book[i]),
    ).length
  }
  const was = structuredClone(el().chart)
  edit(el().chart)
  expect(await save()).toBe(0)
  // a new title between, which the undone data leave alone
  el().chart.title = 'Delta'
  expect(await save()).toBe(0)
  Object.assign(el().chart, structuredClone({ ...was, title: 'Delta' }))
  expect(await save()).toBe(1)
  expect((await chartsOf(base.bytes))[1]).toEqual([
    'Delta 3  Gamma Gamma', // no plain number stands in the formula's cell
  ])
  // Redo and Undo, and a copy made after them
  edit(el().chart)
  expect(await save()).toBe(0)
  Object.assign(el().chart, structuredClone({ ...was, title: 'Delta' }))
  doc.pages[0]!.elements.push(copyOf(el()))
  expect(await save()).toBe(2)
})
it('Undo brings a formula back in a copied chart, a deleted one, and one pasted into a new deck', async () => {
  const { zip, book } = await formulaDeck()
  const kept = (bytes: Uint8Array) =>
    Object.values(unzipSync(bytes)).filter(
      (part) => part.length === book.length && part.every((byte, i) => byte === book[i]),
    ).length
  const save = async (doc: ArtboardDocument, base: PptxBase): Promise<PptxBase> => {
    const { bytes, source } = await savePptxOnto(structuredClone(doc), base)
    return { bytes, source, snapshot: structuredClone(doc) }
  }
  const chart = (page: Page) => chartsIn(page.elements)[0]!.chart

  // a slide duplicated, and the copy changed before its first save
  let { doc, base } = await open(zipSync(zip))
  doc.pages.push(clonePageWithNewIds(doc.pages[1]!))
  chart(doc.pages[2]!).series[0]!.values[0] = 50
  base = await save(doc, base)
  expect(kept(base.bytes)).toBe(1)
  chart(doc.pages[2]!).series[0]!.values[0] = 3
  base = await save(doc, base)
  expect(kept(base.bytes)).toBe(2)

  // changed, saved, deleted, saved, and both undone
  ;({ doc, base } = await open(zipSync(zip)))
  const [before, first] = [structuredClone(doc), base]
  chart(doc.pages[1]!).series[0]!.values[0] = 50
  base = await save(doc, base)
  doc.pages[1]!.elements = doc.pages[1]!.elements.filter((e) => e.type !== 'chart')
  base = await save(doc, base)
  expect(kept(base.bytes)).toBe(0)
  expect(kept((await save(before, base)).bytes)).toBe(1)

  // pasted into a new deck and changed before its first save
  const target = structuredClone(before)
  delete target.masters
  target.pages = [{ ...target.pages[1]!, layout: undefined }]
  const brought = await slideObjects(before.pages, first, new Map())
  for (const el of chartsIn(target.pages[0]!.elements)) el.extensions = brought[el.id]!
  chart(target.pages[0]!).series[0]!.values[0] = 50
  const made = await exportPptx(target)
  expect(kept(made.bytes)).toBe(0)
  base = { bytes: made.bytes, source: made.source, snapshot: structuredClone(target) }
  chart(target.pages[0]!).series[0]!.values[0] = 3
  expect(kept((await save(target, base)).bytes)).toBe(1)
})

function addRow({ categories, series }: Chart) {
  categories.push('Q3')
  series[0]!.values.push(9)
  series.push({ name: 'South', values: [1, 2, 3] })
}

it('a workbook that new data replaced is back when they are undone, and is said to be lost once', async () => {
  const zip = unzipSync(await deck())
  for (const [name, part] of Object.entries(zip)) {
    if (name.endsWith('.xlsx')) {
      zip[name.replace(/xlsx$/, 'xlsb')] = part
      delete zip[name]
    } else if (/chart\d+\.xml\.rels$/.test(name))
      zip[name] = strToU8(strFromU8(part).replace(/\.xlsx/g, '.xlsb'))
    else if (name === '[Content_Types].xml')
      zip[name] = strToU8(
        strFromU8(part)
          .replace(/<Override [^>]*\.xlsx"[^>]*>/g, '')
          .replace(/(Extension=")xlsx/, '$1xlsb'),
      )
  }
  // what a real .xlsb has, which no reader here takes for cells
  const [name] = Object.keys(zip).filter((n) => n.endsWith('.xlsb'))
  zip[name!] = strToU8('not a workbook of XML')
  const opened = await open(zipSync(zip))
  const { doc } = opened
  let { base } = opened
  const changed: string[] = []
  const save = async () => {
    const saved = await savePptxOnto(structuredClone(doc), base)
    base = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
    changed.push(
      Object.keys(unzipSync(saved.bytes))
        .filter((n) => n.endsWith('.xlsb'))
        .join(),
    )
    return exportLosses(saved.notice).workbooks ?? 0
  }
  const books = Object.keys(zip).filter((n) => n.endsWith('.xlsb'))
  const charts = doc.pages.flatMap((p) => chartsIn(p.elements))
  const was = structuredClone(charts.map((el) => el.chart))
  const all = (edit: (chart: Chart) => void) => charts.forEach((el) => edit(el.chart))
  all((chart) => (chart.series[0]!.values[0]! += 10))
  const lost = await save()
  expect(lost).toBeGreaterThan(0)
  all((chart) => (chart.series[0]!.values[0]! += 10))
  expect(await save()).toBe(0)
  charts.forEach((el, i) => (el.chart = structuredClone(was[i]!)))
  expect(await save()).toBe(0)
  expect(changed.at(-1)!.split(',')).toHaveLength(books.length)
  const after = unzipSync(base.bytes)
  expect(Object.values(after).map((part) => strFromU8(part))).toContain('not a workbook of XML')
})

it('a chart written again keeps its alternative text, and a new one has none', async () => {
  const zip = unzipSync(await deck())
  const part = 'ppt/slides/slide1.xml'
  const own = 'descr="Sales &amp;&#10;&quot;costs&quot; $&amp; more"'
  zip[part] = strToU8(
    strFromU8(zip[part]!).replace(
      '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr ',
      (tag) => tag + own + ' ',
    ),
  )
  const { doc, base } = await open(zipSync(zip))
  const charts = chartsIn(doc.pages[0]!.elements)
  for (const { chart } of charts) chart.legend = 'right'
  doc.pages[0]!.elements.push({ ...newChart(charts[0]!), alt: undefined }, copyOf(charts[0]!))
  const saved = await savePptxOnto(doc, base)
  const frames = strFromU8(unzipSync(saved.bytes)[part]!).match(/<p:graphicFrame>.*?<p:nvPr/gs)!
  expect(frames.map((xml) => /\bdescr="[^"]*"/.exec(xml)?.[0])).toEqual([
    own,
    undefined,
    undefined,
    own,
  ])
})

it('a chart of a layout is no element, so its part and its workbook stay', async () => {
  const zip = unzipSync(await deck())
  const change = (path: string, edit: (text: string) => string) =>
    (zip[path] = strToU8(edit(strFromU8(zip[path]!))))
  const rels = 'ppt/slides/_rels/slide2.xml.rels'
  const layout = /slideLayouts\/([^"]+)/.exec(strFromU8(zip[rels]!))![1]
  // the second slide's chart becomes its layout's
  let frame = ''
  let rel = ''
  change('ppt/slides/slide2.xml', (xml) => {
    frame = /<p:graphicFrame>[\s\S]*<\/p:graphicFrame>/.exec(xml)![0]
    return xml.replace(frame, '')
  })
  change(rels, (xml) => {
    rel = /<Relationship [^>]*relationships\/chart"[^>]*>/.exec(xml)![0]
    return xml.replace(rel, '')
  })
  const named = (xml: string) => xml.replace(/((?:r:id|Id)=")rId\d+/, '$1rIdChart')
  change(`ppt/slideLayouts/${layout}`, (xml) =>
    xml.replace('</p:spTree>', () => `${named(frame)}</p:spTree>`),
  )
  change(`ppt/slideLayouts/_rels/${layout}.rels`, (xml) =>
    xml.replace('</Relationships>', () => `${named(rel)}</Relationships>`),
  )
  const { doc, base } = await open(zipSync(zip))
  const shown = [...doc.pages, ...doc.masters!.map((m) => m.page)].flatMap((p) => p.elements)
  expect(chartsIn(shown).map((el) => el.chart.title)).toEqual(['Alpha', 'Beta'])
  MOVES.exchange!(doc, ([el]) => el)
  MOVES['move one, add a new one']!(doc, ([el]) => el)
  for (const el of chartsIn(doc.pages[1]!.elements)) el.chart.series[0]!.values[0]! += 10
  const saved = unzipSync((await savePptxOnto(doc, base)).bytes)
  const chart = /charts\/[^"]+/.exec(rel)![0]
  const book = /embeddings\/[^"]+/.exec(
    strFromU8(zip[`ppt/${chart.replace('/', '/_rels/')}.rels`]!),
  )![0]
  for (const path of [`ppt/${chart}`, `ppt/${book}`]) expect(saved[path]).toEqual(zip[path])
})

/** two slides with a chart each that has cached values and no workbook */
async function cachedDeck() {
  const opened = await openPptx(await createBlankPptx())
  insertBlankSlide(opened, 0)
  for (const index of [0, 1])
    addChart(opened, index, {
      kind: 'bar',
      title: 'Sales',
      categories: ['Q1'],
      series: [{ name: 'North', values: [4.3] }],
      offset,
    })
  const zip = unzipSync(await savePptx(opened))
  for (const path of Object.keys(zip)) {
    if (path.endsWith('.xlsx') || /^ppt\/charts\/_rels\/chart\d+\.xml\.rels$/.test(path))
      delete zip[path]
    if (/^ppt\/charts\/chart\d+\.xml$/.test(path))
      zip[path] = strToU8(
        strFromU8(zip[path]!).replace(
          /<c:externalData\b[^>]*?(?:\/>|>[\s\S]*?<\/c:externalData>)/,
          '',
        ),
      )
  }
  return open(zipSync(zip))
}

it('a changed value undone after a save is saved again in a chart that came without a workbook', async () => {
  const { doc, base } = await cachedDeck()
  const values = chartsIn(doc.pages[0]!.elements)[0]!.chart.series[0]!.values
  values[0] = 9
  const first = await savePptxOnto(doc, base)
  const saved = await savePptxOnto(base.snapshot, { ...first, snapshot: doc })
  const { pages } = (await importPptx(saved.bytes)).doc
  expect(chartsIn(pages[0]!.elements)[0]!.chart.series[0]!.values).toEqual([4.3])
  const zip = unzipSync(saved.bytes)
  const books = Object.keys(zip).filter((path) => path.endsWith('.xlsx'))
  expect(books).toHaveLength(1)
  const sheet = strFromU8(unzipSync(zip[books[0]!]!)['xl/worksheets/sheet1.xml']!)
  expect(/r="B2"[^>]*><v>([^<]*)/.exec(sheet)![1]).toBe('4.3')
  expect(exportLosses(saved.notice).workbooks).toBe(0)
})

it('undoing slide deletion keeps both cached charts without creating or reporting a workbook', async () => {
  const { doc, base } = await cachedDeck()
  doc.pages.pop()
  const first = await savePptxOnto(doc, base)
  const saved = await savePptxOnto(base.snapshot, { ...first, snapshot: doc })
  const back = await importPptx(saved.bytes)
  expect(back.doc.pages.map((p) => chartsIn(p.elements)[0]?.chart.series[0]?.values)).toEqual([
    [4.3],
    [4.3],
  ])
  expect(Object.keys(unzipSync(saved.bytes)).filter((p) => p.endsWith('.xlsx'))).toEqual([])
  expect(exportLosses(saved.notice).workbooks).toBe(0)
  for (const [part, xml] of Object.entries(unzipSync(saved.bytes)))
    if (/^ppt\/charts\/chart\d+\.xml$/.test(part))
      expect(strFromU8(xml)).not.toContain('externalData')
})

it('undoing a slide deletion warns instead of borrowing a lookalike chart’s workbook', async () => {
  const opened = await openPptx(await createBlankPptx())
  insertBlankSlide(opened, 0)
  for (const index of [0, 1])
    addChart(opened, index, {
      kind: 'bar',
      title: 'Sales',
      categories: ['Q1'],
      series: [{ name: 'North', values: [4.3] }],
      offset,
    })
  const zip = unzipSync(await savePptx(opened))
  const sheet = 'xl/worksheets/sheet1.xml'
  const books = Object.keys(zip)
    .filter((path) => path.endsWith('.xlsx'))
    .sort()
  for (const [i, path] of books.entries()) {
    const book = unzipSync(zip[path]!)
    const cell = '<c r="B2"><v>4.3</v></c>'
    const xml = strFromU8(book[sheet]!)
    expect(xml).toContain(cell)
    book[sheet] = strToU8(
      xml.replace(
        cell,
        `<c r="B2"><f>F2${i ? '/' : '*'}2</f><v>4.3</v></c><c r="F2"><v>${i ? 8.6 : 2.15}</v></c>`,
      ),
    )
    zip[path] = zipSync(book)
  }
  const { doc, base } = await open(zipSync(zip))
  doc.pages.pop()
  const first = await savePptxOnto(doc, base)
  const saved = await savePptxOnto(base.snapshot, {
    bytes: first.bytes,
    source: first.source,
    snapshot: doc,
  })
  const parts = unzipSync(saved.bytes)
  const sheets = Object.entries(parts)
    .filter(([path]) => path.endsWith('.xlsx'))
    .map(([, bytes]) => strFromU8(unzipSync(bytes)[sheet]!))
  expect(sheets).toHaveLength(2)
  expect(sheets.filter((xml) => xml.includes('<f>F2*2</f>'))).toHaveLength(1)
  expect(sheets.filter((xml) => xml.includes('<c r="B2"><v>4.3</v></c>'))).toHaveLength(1)
  expect(exportLosses(saved.notice).workbooks).toBe(1)
})

it('a chart pasted from another deck has a new workbook, and the save says so once', async () => {
  const other = await open(await deck())
  const { doc, base } = await open(await savePptx(await openPptx(await createBlankPptx())))
  doc.pages[0]!.elements.push(copyOf(chartsIn(other.doc.pages[0]!.elements)[0]!))
  const saved = await savePptxOnto(structuredClone(doc), base)
  expect(exportLosses(saved.notice)).toMatchObject({ lost: [], effects: [], workbooks: 1 })
  const next = { bytes: saved.bytes, source: saved.source, snapshot: structuredClone(doc) }
  chartsIn(doc.pages[0]!.elements)[0]!.chart.title = 'Another title'
  expect((await savePptxOnto(doc, next)).notice).toEqual([])
})

it('moving a ChartEx picture keeps its chart part', async () => {
  const deck = await openPptx(await createBlankPptx())
  addChart(deck, 0, {
    kind: 'waterfall',
    offset,
    categories: ['A', 'B'],
    series: [{ name: 'Sales', values: [10, 20] }],
  })
  const part = 'ppt/charts/chartEx1.xml'
  const original = deck.archive
    .readText(part)!
    .replace('<cx:subtotals/>', '<cx:subtotals><cx:idx val="1"/></cx:subtotals>')
  deck.archive.entries.set(part, Buffer.from(original))
  const { doc, base } = await open(await savePptx(deck))
  const el = doc.pages[0]!.elements.at(-1)!
  expect(el.type).toBe('image')
  el.x += 30
  const saved = await savePptxOnto(doc, base)
  expect(strFromU8(unzipSync(saved.bytes)[part]!)).toBe(original)
})

it('one of two values put back after separate saves has its formula again, also with quoted references', async () => {
  const sheet = 'xl/worksheets/sheet1.xml'
  const zip = unzipSync(await deck())
  for (const path of Object.keys(zip).filter((p) => /charts\/chart\d+\.xml$/.test(p)))
    zip[path] = strToU8(strFromU8(zip[path]!).replace(/<c:f>Sheet1!/g, "<c:f>'Sheet1'!"))
  for (const path of Object.keys(zip).filter((p) => p.endsWith('.xlsx'))) {
    const book = unzipSync(zip[path]!)
    book[sheet] = strToU8(
      strFromU8(book[sheet]!).replace(
        /<c r="(B[23])"([^>]*)><v>/g,
        (_all, cell: string, rest: string) => `<c r="${cell}"${rest}><f>${cell}0*2</f><v>`,
      ),
    )
    zip[path] = zipSync(book)
  }
  const quoted = Object.entries(zip).filter(
    ([path, part]) => /chart\d+\.xml$/.test(path) && strFromU8(part).includes("'Sheet1'!$B$2"),
  )
  expect(quoted).toHaveLength(3)
  let { doc, base } = await open(zipSync(zip))
  /** the cells B2 and B3 of each chart's workbook after a save: a formula or a value */
  const saved = async (change: (chart: ChartElement['chart']) => void) => {
    doc = structuredClone(doc)
    change(chartsIn(doc.pages[0]!.elements)[0]!.chart)
    const { bytes, source } = await savePptxOnto(structuredClone(doc), base)
    base = { bytes, source, snapshot: structuredClone(doc) }
    return Object.entries(unzipSync(bytes))
      .filter(([path]) => path.endsWith('.xlsx'))
      .map(([, book]) =>
        [
          ...strFromU8(unzipSync(book)[sheet]!).matchAll(
            /<c r="B[23]"[^>]*>(?:<f>([^<]*)<\/f>)?(?:<v>([^<]*))?/g,
          ),
        ]
          .map(([, formula, value]) => formula ?? value)
          .join(),
      )
      .sort()
  }
  const whole = 'B20*2,B30*2'
  const put = (at: number, value: number) => (chart: ChartElement['chart']) => {
    chart.series[0]!.values[at] = value
  }
  expect(await saved(put(0, 9))).toEqual(['9,B30*2', whole, whole])
  expect(await saved(put(1, 8))).toEqual(['9,8', whole, whole])
  expect(await saved((chart) => (chart.title = 'Later'))).toEqual(['9,8', whole, whole])
  expect(await saved(put(1, 5))).toEqual(['9,B30*2', whole, whole])
  expect(await saved(put(0, 1))).toEqual([whole, whole, whole])
  expect((await chartsOf(base.bytes)).flat().join()).toContain('Later')
})
