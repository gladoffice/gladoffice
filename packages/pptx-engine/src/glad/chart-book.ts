// SPDX-License-Identifier: Apache-2.0
// The workbook behind a chart that is written again (docs/spec/pptx-mapping.md, Chart
// workbooks). The engine gives such a chart a new workbook of its values; this puts the
// chart's own back, with the changed values in its cells, wherever that can be done.
import { Buffer } from 'buffer'
import { parseChartXml, type ChartModel } from '../chart'
import { parseChartExXml } from '../chartex'
import { CHART_WORKBOOK_REL_TYPE, XLSX_CONTENT_TYPE } from '../chart-workbook'
import { bubbleSizeHeaderRefs, workbookCellTexts } from '../chart-workbook-read'
import { relTarget } from '../dgm-write'
import type { OpenedPptx } from '../index'
import { ensureDefaultContentType } from '../media-insert'
import { appendRelationship } from '../part-registry'
import { removeRelationshipAndCollectOwnedTarget } from '../resource-cleanup'
import { escapeXmlAttr, escapeXmlText, hasContentTypeOverride } from '../xml-utils'
import { relsPathFor, resolveTarget, type PackageArchive, type Relationship } from '../zip'
import { type Area, cellName, type CellWrite, type Place, writeCells } from './chart-cells'
import { isExtended, placeAt, type Range, rangeOf, seriesXml } from './chart-ranges'

/** A chart part and its workbook, as they are now */
export interface ChartBook {
  xml: string
  rel?: Relationship
  path?: string
  bytes?: Uint8Array
  type?: string
}

const EXTERNAL = /(<cx?:externalData\b[^>]*\br:id=")([^"]+)"/

export function chartBook(archive: PackageArchive, chartPath: string): ChartBook {
  const xml = archive.readText(chartPath) ?? ''
  const rel = archive.readRels(chartPath).get(EXTERNAL.exec(xml)?.[2] ?? '')
  if (!rel || rel.targetMode === 'External') return { xml, rel }
  const path = resolveTarget(chartPath, rel.target)
  const types = archive.readText('[Content_Types].xml') ?? ''
  const tags = [...types.matchAll(/<(?:Override|Default)\b[^>]*>/g)].map(([tag]) => tag)
  const tag =
    tags.find((t) => t.includes(`PartName="/${path}"`)) ??
    tags.find((t) => t.includes(`Extension="${path.split('.').pop()}"`))
  const type = /\bContentType="([^"]*)"/.exec(tag ?? '')?.[1]
  return { xml, rel, path, bytes: archive.entries.get(path), type }
}

const replaced = new WeakMap<OpenedPptx, number>()
/** How many charts of the deck lost their workbook to a new one since it was opened. */
export const replacedChartWorkbooks = (opened: OpenedPptx): number => replaced.get(opened) ?? 0

/** The part of the chart whose shape on the slide part `slide` is `frame` */
export function chartPartOf(
  archive: PackageArchive,
  slide: string,
  frame: string,
): string | undefined {
  const id = /<cx?:chart\b[^>]*\br:id=["']([^"']+)["']/.exec(frame)?.[1]
  const rel = id ? archive.readRels(slide).get(id) : undefined
  return rel && resolveTarget(slide, rel.target)
}

/**
 * Gives the chart just written as the part `chart` the workbook of `old`, the chart it comes
 * from. `sameData` says that no value, name or category was changed; `sameLook` that nothing else
 * was, and the part is the old one with the new data. False: it has a new one.
 */
export function putChartBook(
  opened: OpenedPptx,
  chart: string,
  old: ChartBook,
  sameData: boolean,
  sameLook = false,
): boolean {
  if (!old.rel || putBack(opened, chart, old, sameData, sameLook)) return true
  replaced.set(opened, replacedChartWorkbooks(opened) + 1)
  return false
}

function putBack(
  opened: OpenedPptx,
  chart: string,
  old: ChartBook,
  sameData: boolean,
  sameLook: boolean,
): boolean {
  const { archive } = opened
  const made = chartBook(archive, chart)
  if (!made.rel || !made.bytes) return true
  // a part that is not in the package has nothing to keep
  if (old.rel!.targetMode !== 'External' && !old.bytes) return true
  const next = rebind(old, made, sameData)
  removeRelationshipAndCollectOwnedTarget(archive, chart, made.rel.id)

  let id: string
  if (next && old.rel!.targetMode === 'External') {
    id = appendRelationship(archive, chart, old.rel!.type, escapeXmlAttr(old.rel!.target))
    const rels = relsPathFor(chart)
    const linked = archive
      .readText(rels)!
      .replace(`Id="${id}"`, (attr) => `${attr} TargetMode="External"`)
    archive.entries.set(rels, Buffer.from(linked, 'utf8'))
  } else {
    // still there: another chart's, which may have been given the name meanwhile
    const taken = !!old.path && archive.entries.has(old.path)
    // another chart on the same workbook keeps it as it was before this one's values went in
    if (taken && made.path === old.path && old.bytes) archive.entries.set(old.path!, old.bytes)
    const bytes = next ? (next.bytes ?? old.bytes) : made.bytes
    const ext = next ? old.path!.split('.').pop()! : 'xlsx'
    let path = old.path!
    if (!next || taken)
      for (let n = 1; path === old.path || archive.entries.has(path); n++)
        path = `ppt/embeddings/Microsoft_Excel_Worksheet${n}.${ext}`
    if (bytes) archive.entries.set(path, bytes)
    declareType(opened, path, ext, (next && old.type) || XLSX_CONTENT_TYPE)
    id = appendRelationship(
      archive,
      chart,
      next ? old.rel!.type : CHART_WORKBOOK_REL_TYPE,
      escapeXmlAttr(relTarget(chart, path)),
    )
  }
  const data = next?.xml ?? made.xml
  const xml = (sameLook ? withDataOf(old.xml, data) : data).replace(
    EXTERNAL,
    (_all, head: string) => `${head}${id}"`,
  )
  archive.entries.set(chart, Buffer.from(xml, 'utf8'))
  return !!next
}

function declareType(opened: OpenedPptx, path: string, ext: string, type: string): void {
  const { archive } = opened
  ensureDefaultContentType(opened, ext, type)
  const at = '[Content_Types].xml'
  const types = archive.readText(at) ?? ''
  const byExtension = [...types.matchAll(/<Default\b[^>]*>/g)].some(
    ([tag]) => tag.includes(`Extension="${ext}"`) && tag.includes(`ContentType="${type}"`),
  )
  if (byExtension || hasContentTypeOverride(types, path)) return
  const override = `<Override PartName="/${escapeXmlAttr(path)}" ContentType="${type}"/></Types>`
  archive.entries.set(
    at,
    Buffer.from(
      types.replace('</Types>', () => override),
      'utf8',
    ),
  )
}

/** One series; a bubble chart's sizes are a series of their own, as in its workbook */
interface Row {
  name: string
  values: (number | null)[]
  /** the inner XML of the elements that say where the name, values and categories are */
  nameXml?: string
  valuesXml?: string
  categoriesXml?: string
  nameAt?: Range
  at?: Range
}
interface ChartData {
  categories: string[]
  rows: Row[]
  categoriesAt?: Range
}

const keyOf = ({ sheet, c, r }: Place) => `${sheet}!${cellName(c, r)}`

function formulaOf(range: Range, asRange: boolean): string {
  const cell = (i: number) => {
    const { c, r } = placeAt(range, i)
    return cellName(c, r).replace(/^([A-Z]+)/, '$$$1$$')
  }
  const plain = /^[A-Za-z_][A-Za-z0-9_]*$/.test(range.sheet)
  const sheet = plain ? range.sheet : `'${range.sheet.replace(/'/g, "''")}'`
  return escapeXmlText(`${sheet}!${cell(0)}${asRange ? `:${cell(range.n - 1)}` : ''}`)
}

function readData({ xml, bytes }: ChartBook): ChartData | undefined {
  const model: ChartModel | null = isExtended(xml) ? parseChartExXml(xml) : parseChartXml(xml)
  if (!model) return undefined
  const sizeRefs = bubbleSizeHeaderRefs(xml)
  const sizeNames = bytes
    ? workbookCellTexts(
        bytes,
        sizeRefs.map((r) => r ?? 'A0'),
      )
    : []
  let bubble = 0
  const series = seriesXml(xml)
  const rows = model.series.flatMap((s, i): Row[] => {
    const own = series[i]
    const nameAt = rangeOf(own?.name)
    const at = rangeOf(own?.values[0], nameAt)
    const row = {
      ...{ name: s.name ?? '', nameXml: own?.name, nameAt },
      ...{ values: s.values, valuesXml: own?.values[0], at, categoriesXml: own?.categories },
    }
    if (!s.bubbleSizes) return [row]
    const sizesAt = rangeOf(own?.values[1], nameAt)
    return [
      row,
      {
        name: sizeNames[bubble++] ?? '',
        values: s.bubbleSizes,
        valuesXml: own?.values[1],
        at: sizesAt,
        nameAt: sizesAt?.down && sizesAt.r > 1 ? { ...sizesAt, r: sizesAt.r - 1, n: 1 } : undefined,
      },
    ]
  })
  const xs = model.series.find((s) => s.xValues)?.xValues
  return {
    categories:
      xs && model.categories.every((c) => c === '')
        ? xs.map((x) => (x === null ? '' : String(x)))
        : model.categories,
    rows,
    categoriesAt: rangeOf(series[0]?.categories, rangeOf(series[0]?.name)),
  }
}

const sameList = (a: unknown[], b: unknown[]) =>
  a.length === b.length && a.every((v, i) => v === b[i])

/**
 * The new chart part on the old workbook, and that workbook when cells of it changed;
 * undefined when the new data cannot be put into it.
 */
function rebind(
  old: ChartBook,
  made: ChartBook,
  sameData: boolean,
): { xml: string; bytes?: Uint8Array } | undefined {
  const was = readData(old)
  const now = readData(made)
  if (!was || !now) return sameData ? { xml: made.xml } : undefined

  // A series takes the cells of the one in its place, so the data stay one block. A chart
  // with the same data may list its series in another order: its lines after its columns.
  const free = new Set(was.rows)
  const from = new Map<Row, Row>()
  const alike = (a: Row, b: Row) => a.name === b.name && sameList(a.values, b.values)
  const inPlace = (a: Row, b: Row) => was.rows.indexOf(a) === now.rows.indexOf(b)
  for (const like of sameData ? [alike, inPlace] : [inPlace])
    for (const row of now.rows) {
      const match = from.has(row) ? undefined : [...free].find((r) => like(r, row))
      if (!match) continue
      from.set(row, match)
      free.delete(match)
    }

  const writes: CellWrite[] = []
  const used = new Map<string, Place>()
  /** the range of `next`, whose cells that differ from `prev` are written; undefined: no range */
  const fill = (
    range: Range | undefined,
    prev: (string | number | null)[] | undefined,
    next: (string | number | null)[],
  ): Range | undefined => {
    if (!range || (prev && prev.length !== range.n)) return undefined
    for (const [i, value] of next.entries())
      if (!prev || value !== prev[i])
        writes.push({ ...placeAt(range, i), value, added: !prev || i >= prev.length })
    return { ...range, n: next.length }
  }
  const use = (range: Range | undefined) => {
    for (let i = 0; i < (range?.n ?? 0); i++) {
      const place = placeAt(range!, i)
      used.set(keyOf(place), place)
    }
  }

  const base = was.rows.filter((r) => r.at).at(-1)
  let added = 0
  const targets = now.rows.map((row) => {
    const own = from.get(row)
    const step = own ? 0 : ++added
    const moved = (range: Range | undefined): Range | undefined =>
      range && {
        ...range,
        n: 1,
        c: range.c + (base!.at!.down ? step : 0),
        r: range.r + (base!.at!.down ? 0 : step),
      }
    const sameName = own && (sameData || own.name === row.name)
    const sameValues = own && (sameData || sameList(own.values, row.values))
    const nameAt = sameName
      ? own.nameAt
      : fill(own ? own.nameAt : moved(base?.nameAt), own && [own.name], [row.name])
    const at = sameValues ? own.at : fill(own ? own.at : moved(base?.at), own?.values, row.values)
    use(nameAt)
    use(at)
    return { own, sameName, sameValues, nameAt, at }
  })
  if (targets.some((t) => !(t.sameName || t.nameAt) || !(t.sameValues || t.at))) return undefined

  const sameCategories = sameData || sameList(was.categories, now.categories)
  const isNumeric = (row: Row | undefined) => /<c:num(?:Ref|Lit)>/.test(row?.categoriesXml ?? '')
  const numeric = isNumeric(was.rows[0]) || isNumeric(now.rows[0])
  const cellValue = (text: string) =>
    numeric && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text
  const categoriesAt = sameCategories
    ? was.categoriesAt
    : fill(was.categoriesAt, was.categories.map(cellValue), now.categories.map(cellValue))
  if (!sameCategories && !categoriesAt) return undefined
  use(categoriesAt)

  let bytes: Uint8Array | undefined
  const gone = new Map<string, Place>()
  const before = [was.categoriesAt, ...was.rows.flatMap((r) => [r.nameAt, r.at])]
  if (!sameData)
    for (const range of before)
      for (let i = 0; i < (range?.n ?? 0); i++) {
        const place = placeAt(range!, i)
        if (!used.has(keyOf(place))) gone.set(keyOf(place), place)
      }
  if (writes.length || gone.size) {
    const cleared = [...gone.values()].map((place) => ({ ...place, value: null }))
    const areas = new Map<string, { was: Area; now: Area }>()
    for (const { sheet } of [...cleared, ...writes]) {
      const places = before.flatMap((range) =>
        Array.from({ length: range?.n ?? 0 }, (_, i) => placeAt(range!, i)),
      )
      areas.set(sheet, { was: around(places, sheet), now: around([...used.values()], sheet) })
    }
    bytes = old.bytes && writeCells(old.bytes, [...cleared, ...writes], areas)
    if (!bytes) return undefined
  }

  const withFormula = (xml: string, formula: string) =>
    xml.replace(/(<cx?:f\b[^>]*>)[^<]*/, (_all, tag: string) => tag + formula)
  const placed = (xml: string, range: Range | undefined, list: boolean) =>
    range ? withFormula(xml, formulaOf(range, list)) : xml
  const ofPoints = made.xml.includes('<c:xVal>')
  const oldCategories = (row: Row | undefined, made: string) => {
    const xml = row?.categoriesXml ?? was.rows[0]?.categoriesXml
    // points stand at numbers: names stay in the cells, and count as 1, 2, 3
    return xml && ofPoints && !isNumeric(row)
      ? withFormula(made, /<c:f>([^<]*)/.exec(xml)?.[1] ?? '')
      : (xml ?? null)
  }
  let k = 0
  const texts = seriesXml(made.xml).map((ser) => {
    const first = targets[k]
    return {
      name: first?.sameName
        ? (first.own!.nameXml ?? null)
        : placed(ser.name ?? '', first?.nameAt, false),
      categories: sameCategories
        ? oldCategories(first?.own, ser.categories ?? '')
        : placed(ser.categories ?? '', categoriesAt, true),
      values: ser.values.map((xml) => {
        const target = targets[k++]
        return target?.sameValues ? target.own!.valuesXml : placed(xml, target?.at, true)
      }),
    }
  })
  return { xml: withSeries(made.xml, texts), bytes }
}

/**
 * The workbook `first` with the data of the chart `now`, whose own came from it in earlier saves: a
 * formula those wrote a value over is there again where the value is the first one again. Undefined
 * when the data do not go into the cells the chart names.
 */
export function firstChartBook(first: ChartBook, now: ChartBook): Uint8Array | undefined {
  const next = first.type === now.type ? rebind(first, now, false) : undefined
  // `'Sheet1'!B2` and `Sheet1!$B$2` are one cell
  const refs = (xml: string) =>
    (xml.match(/<cx?:f\b[^>]*>[^<]*/g) ?? []).join().replace(/'|&apos;|\$/g, '')
  return next && refs(next.xml) === refs(now.xml) ? (next.bytes ?? first.bytes) : undefined
}

const around = (places: Place[], sheet: string): Area => {
  const on = places.filter((p) => p.sheet === sheet)
  const [cs, rs] = [on.map((p) => p.c), on.map((p) => p.r)]
  const low = (list: number[]) => list.reduce((a, b) => Math.min(a, b), Infinity)
  const high = (list: number[]) => list.reduce((a, b) => Math.max(a, b), 0)
  return { c1: low(cs), r1: low(rs), c2: high(cs), r2: high(rs) }
}

/** What stands in a series' elements; null: the element goes, undefined: it stays */
interface SeriesText {
  name: string | null
  categories: string | null | undefined
  values: (string | undefined)[]
}

/** The chart part `xml` with the names, categories and values of `data`, which has as many series
 * and says where in the workbook they are. Numbers keep their format. */
function withDataOf(xml: string, data: string): string {
  const own = seriesXml(xml)
  const points = (part = '') => [...part.matchAll(/<c:v>([^<]*)/g)].map(([, v]) => v)
  const formatted = (now: string, was = '') => {
    const format = /<c:formatCode>[^<]*<\/c:formatCode>/.exec(was)?.[0]
    return format ? now.replace(/<c:formatCode>[^<]*<\/c:formatCode>/, () => format) : now
  }
  return withSeries(
    xml,
    seriesXml(data).map((ser, i) => {
      const was = own[i]?.categories
      const at = /<c:f>([^<]*)/.exec(ser.categories ?? '')?.[1]
      const same = was && at !== undefined && sameList(points(was), points(ser.categories))
      return {
        name: ser.name ?? null,
        // the same dates stay dates
        categories: same
          ? was.replace(/(<c:f>)[^<]*/, (_all, tag: string) => tag + at)
          : ser.categories,
        values: ser.values.map((v, k) => formatted(v, own[i]?.values[k])),
      }
    }),
  )
}

function withSeries(xml: string, texts: SeriesText[]): string {
  const put = (part: string, tag: string, text: string | null | undefined) =>
    text !== undefined
      ? part.replace(
          new RegExp(`(<(${tag})(?:\\s[^>/]*)?>)[\\s\\S]*?(</\\2>)`),
          (_all, open: string, _tag, close: string) => (text === null ? '' : open + text + close),
        )
      : part
  let i = 0
  if (isExtended(xml)) {
    let k = 0
    return xml
      .replace(/<cx:data\b[\s\S]*?<\/cx:data>/g, (data) => {
        const t = texts[i++]
        return put(put(data, 'cx:strDim', t?.categories), 'cx:numDim', t?.values[0])
      })
      .replace(/<cx:txData>[\s\S]*?<\/cx:txData>/g, (name) =>
        put(name, 'cx:txData', texts[k++]?.name),
      )
  }
  return xml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
    const t = texts[i++]
    // without a name of its own, the first c:tx is a data label's
    const named = seriesXml(ser)[0]?.name === undefined ? ser : put(ser, 'c:tx', t?.name)
    const labelled = put(named, 'c:cat|c:xVal', t?.categories)
    return put(put(labelled, 'c:val|c:yVal', t?.values[0]), 'c:bubbleSize', t?.values[1])
  })
}
