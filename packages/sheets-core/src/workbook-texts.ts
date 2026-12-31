// SPDX-License-Identifier: Apache-2.0
// The texts of a workbook for a translation, and a translation as the edits that write it
// (docs/spec/translate-document.md, Workbooks): the CLI, a copy and Replace write the same ones.
import { isRtlLang } from '@gladoffice/i18n'
import {
  acceptTexts,
  markedText,
  type TextPlace,
  type TextRun,
  type TranslatableText,
  type TranslatedPart,
} from '@gladoffice/i18n/translate-texts'
import { officeRelationshipKind, readRelationships } from '@gladoffice/ooxml-repair/opc'
import {
  attr,
  children,
  decode,
  localName,
  parse,
  textOf,
  walk,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { parseAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { resolveStyleColor } from '@gladoffice/xlsx-gateway/domain/style-color'
import { resolveRelTarget } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import { decodeXlsxEscapes } from '@gladoffice/xlsx-gateway/gateway/xlsx-escapes'
import type {
  CellEdit,
  EntrySource,
  SheetNoteState,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { SheetNote } from '@gladoffice/xlsx-gateway/gateway/xlsx-notes'
import type { SheetPageSetupState } from '@gladoffice/xlsx-gateway/gateway/xlsx-page-setup'
import type { SheetEditPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import {
  dedupeSheetName,
  fitsCell,
  headerFooterFits,
} from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { decodeHeaderFooter } from '@gladoffice/xlsx-gateway/glad/header-footer'
import { areasOf, type Area } from '@gladoffice/xlsx-gateway/glad/move-references'
import { relsOf, workbookParts } from '@gladoffice/xlsx-gateway/glad/workbook-parts'
import { worksheetCells } from '@gladoffice/xlsx-gateway/glad/xlsx-worksheet-cells'
import type {
  WorkbookChartEdit,
  WorkbookRichRun,
} from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { comparedCells, ruleFormula, type PlacedFormula } from './workbook-compares'

type RunFormat = Omit<WorkbookRichRun, 'text'>
interface Run extends TextRun {
  format?: RunFormat
  /** what an atom writes: a line break, a header's field code */
  raw?: string
}

/** A text that stays in its language, and why; equal texts are named once. */
export interface KeptText {
  place: TextPlace
  at: string
  text: string
  why: 'compared' | 'thread'
}

type Found = TranslatableText & { runs: readonly Run[] } & (
    | { kind: 'cell'; sheet: string; row: number; column: number }
    | { kind: 'name'; sheet: string }
    | { kind: 'chart'; chart: string; part: 'title' | 'category' | 'value' }
    | { kind: 'note'; sheet: string; note: SheetNote }
    | { kind: 'page'; sheet: string; half: 'header' | 'footer'; section: Section }
  )
type Section = 'left' | 'center' | 'right'
/** where a text is, without the text */
type Spot<F = Found> = F extends Found ? Omit<F, keyof TranslatableText> : never

interface Sheet {
  name: string
  cells: boolean
  rtl: boolean
  notes: SheetNote[]
  header: Partial<Record<Section, string>>
  footer: Partial<Record<Section, string>>
}

/** What a translation changes, by the sheets' names in the file; `notes` are a sheet's whole set. */
export interface WorkbookTextEdits {
  /** every sheet, in the order of the tabs */
  sheets: string[]
  cells: { sheet: string; row: number; column: number; value: string; rich?: WorkbookRichRun[] }[]
  names: { sheet: string; name: string }[]
  /** `texts` are the titles as they were */
  charts: (WorkbookChartEdit & { texts: TranslatableText[] })[]
  notes: { sheet: string; notes: SheetNote[]; changed: SheetNote[] }[]
  pages: ({ sheet: string } & Pick<SheetPageSetupState, 'header' | 'footer' | 'rightToLeft'>)[]
}

const child = (el: El, name: string) => children(el).find((each) => localName(each) === name)
const all = (el: El, name: string) => walk(el).filter((each) => localName(each) === name)
const isOn = (el: El | undefined, value = 'val') =>
  !!el && !/^(?:0|false|none)$/.test(attr(el, value) ?? '')
const cellArea = (row: number, column: number): Area => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

// ───────────────────────────── a text's runs

/** Text with its line breaks as things in the line, so that a translation keeps them. */
const lines = (text: string, format?: RunFormat): Run[] =>
  text
    .split(/(\r?\n)/)
    .filter(Boolean)
    .map((part) =>
      /^\r?\n$/.test(part) ? { raw: '\n' } : { text: part, ...(format && { format }) },
    )

function stringRuns(item: El, theme: readonly string[] | undefined): Run[] {
  const runs: Run[] = []
  for (const part of children(item)) {
    const text = localName(part) === 'r' ? child(part, 't') : part
    if (!text || localName(text) !== 't') continue
    const words = decodeXlsxEscapes(textOf(text))
    const format = text === part ? undefined : formatOf(child(part, 'rPr'), theme)
    const last = runs.at(-1)
    const now = lines(words, format)
    const [first] = now
    if (last?.text && first?.text && JSON.stringify(last.format) === JSON.stringify(first.format)) {
      last.text += first.text
      now.shift()
    }
    runs.push(...now)
  }
  return runs
}

function formatOf(properties: El | undefined, theme: readonly string[] | undefined): RunFormat {
  const get = (name: string) => properties && child(properties, name)
  const underline = get('u')
  const value = (name: string) => {
    const el = get(name)
    return el && attr(el, 'val')
  }
  const style = value('u')
  const color = colorOf(get('color'), theme)
  const size = Number(value('sz'))
  const family = value('rFont')
  const vertAlign = value('vertAlign')
  return {
    bold: isOn(get('b')),
    italic: isOn(get('i')),
    underline: isOn(underline),
    ...(/^(?:double|singleAccounting|doubleAccounting)$/.test(style ?? '') && {
      underlineStyle: style as RunFormat['underlineStyle'],
    }),
    strikethrough: isOn(get('strike')),
    ...(color && { color }),
    ...(size > 0 && { size }),
    ...(family && { family: decode(family) }),
    ...((vertAlign === 'subscript' || vertAlign === 'superscript') && { vertAlign }),
  }
}

function colorOf(el: El | undefined, theme: readonly string[] | undefined): string | undefined {
  if (!el) return undefined
  const rgb = attr(el, 'rgb')
  if (rgb) return `#${rgb.slice(-6).toUpperCase()}`
  const slot = attr(el, 'theme')
  if (slot === undefined) return undefined
  return resolveStyleColor({ theme: Number(slot), tint: Number(attr(el, 'tint') ?? 0) }, theme)
}

/** A header's text: its field codes are things in the line, and `&&` is an ampersand. */
const headerRuns = (text: string): Run[] =>
  Array.from(text.matchAll(/&[^&]|\r?\n|(?:&&|[^&\r\n])+/g), ([part]) =>
    /^(?:&[^&]|\r?\n)$/.test(part) ? { raw: part } : { text: part.replaceAll('&&', '&') },
  )

// ───────────────────────────── reading

async function read(source: EntrySource) {
  const parts = await workbookParts(source, { read: true })
  const paths = await source.paths()
  const tree = async (part: string | undefined) => {
    const path = part && parts.entry(part)
    return path ? (parse(await source.readText(path))?.root ?? null) : null
  }
  const related = async (part: string, ...kinds: string[]) => {
    const path = parts.entry(relsOf(part))
    if (!path) return []
    return readRelationships(await source.readText(path)).flatMap(({ type, target, external }) => {
      const kind = officeRelationshipKind(type) ?? type.replace(/^.*\//, '')
      return external || !kinds.includes(kind)
        ? []
        : [{ kind, part: resolveRelTarget(part, target) }]
    })
  }
  const one = async (kind: string) => tree((await related(parts.workbook, kind))[0]?.part)
  const book = (await tree(parts.workbook))!
  const strings = children((await one('sharedStrings')) ?? book).filter(
    (el) => localName(el) === 'si',
  )
  const theme = themeColors(await one('theme'))

  const definedNames = all(book, 'definedName').map((el) => ({
    name: attr(el, 'name') ?? '',
    formula: textOf(el),
  }))
  const workbook = { sheets: [] as { name: string; tables: Tables }[], definedNames }
  const formulas: PlacedFormula[] = []
  const compared: { sheet: string; area: Area }[] = []
  const found: Found[] = []
  const kept: KeptText[] = []
  const sheets: Sheet[] = []
  let lastColumn = 0

  for (const name of parts.names) {
    const part = parts.sheets.get(name)
    const id = `s${sheets.length + 1}`
    const sheet: Sheet = {
      name,
      cells: parts.kinds.get(name) === 'worksheet',
      rtl: false,
      notes: [],
      header: {},
      footer: {},
    }
    sheets.push(sheet)
    const put = (key: string, place: TextPlace, at: string, runs: Run[], spot: Spot) => {
      const text = markedText(runs)
      if (text !== null) found.push({ id: `${id}/${key}`, place, at, text, runs, ...spot } as Found)
    }
    put('name', 'sheetName', name, [{ text: name }], { kind: 'name', sheet: name })
    const tables: Tables = []
    workbook.sheets.push({ name, tables })
    if (!part) continue
    const xml = await source.readText(part)
    const start = xml.search(/<(?:\w+:)?sheetData\b/)
    const end = /<\/(?:\w+:)?sheetData>/.exec(xml)
    const around = parse(end ? xml.slice(0, start) + xml.slice(end.index + end[0].length) : xml)
    const arrays: Area[] = []

    if (sheet.cells)
      for (const cell of worksheetCells(xml)) {
        if (!cell.address) continue
        const { row, column } = parseAddress(cell.address)
        lastColumn = Math.max(lastColumn, column)
        const { formula } = cell
        if (formula) {
          const areas = formula.ref && formula.type !== 'normal' ? areasOf(formula.ref) : []
          const area = areas[0] ?? cellArea(row, column)
          if (formula.type === 'array' || formula.type === 'dataTable') arrays.push(area)
          if (formula.text)
            formulas.push({
              sheet: name,
              area,
              text: decodeXlsxEscapes(decode(formula.text)),
            })
          continue
        }
        if (arrays.some((area) => holdsCell(area, row, column))) continue
        const own = xml.slice(cell.start, cell.end)
        const type = /^<[^>]*?\st\s*=\s*["'](\w+)/.exec(own)?.[1]
        if (type !== 's' && type !== 'inlineStr' && type !== 'str') continue
        const element = parse(own)?.root
        const value = element && child(element, 'v')
        const item =
          type === 's' ? strings[Number(value && textOf(value))] : element && child(element, 'is')
        const runs =
          type === 'str'
            ? lines(decodeXlsxEscapes(value ? textOf(value) : ''))
            : item
              ? stringRuns(item, theme)
              : []
        const rest = { kind: 'cell', sheet: name, row, column } as const
        put(cell.address, 'cell', `${name}!${cell.address}`, runs, rest)
      }
    if (around) readRules(name, around.root, formulas, compared, sheet)

    for (const { part: path } of await related(part, 'table')) {
      const table = await tree(path)
      const range = table && areasOf(attr(table, 'ref') ?? '')[0]
      if (!range) continue
      filtered(name, table, compared)
      tables.push({
        range,
        name: decode(attr(table, 'displayName') ?? attr(table, 'name') ?? ''),
        headerRowCount: Number(attr(table, 'headerRowCount') ?? 1),
        columns: all(table, 'tableColumn').map((el) =>
          decodeXlsxEscapes(decode(attr(el, 'name') ?? '')),
        ),
      })
    }
    for (const { part: path } of await related(part, 'pivotTable')) {
      const pivot = await tree(path)
      const location = pivot && child(pivot, 'location')
      const area = location && areasOf(attr(location, 'ref') ?? '')[0]
      // the page fields stand above it, one empty row between
      const above = Number((location && attr(location, 'rowPageCount')) ?? 0)
      if (area)
        compared.push({
          sheet: name,
          area: { ...area, startRow: Math.max(0, area.startRow - (above && above + 1)) },
        })
    }

    let charts = 0
    for (const { part: drawing } of await related(part, 'drawing'))
      for (const { part: path } of await related(drawing, 'chart')) {
        const chart = await tree(path)
        const stored = parts.entry(path)
        if (!chart || !stored) continue
        const key = `chart${++charts}`
        for (const [title, el] of chartTitles(chart))
          put(`${key}/${title}`, 'chart', name, [{ text: el }], {
            kind: 'chart',
            chart: stored,
            part: title,
          })
      }

    const signed = new Set<string>()
    for (const { part: path } of await related(part, 'threadedComment')) {
      const threads = await tree(path)
      for (const el of threads ? all(threads, 'threadedComment') : []) {
        const at = attr(el, 'ref') ?? ''
        signed.add(at)
        const text = child(el, 'text')
        kept.push({
          place: 'comment',
          at: `${name}!${at}`,
          text: text ? textOf(text) : '',
          why: 'thread',
        })
      }
    }
    for (const { part: path } of await related(part, 'comments')) {
      const comments = await tree(path)
      const authors = comments ? all(comments, 'author').map(textOf) : []
      for (const el of comments ? all(comments, 'comment') : []) {
        const at = attr(el, 'ref') ?? ''
        const body = child(el, 'text')
        const text = body
          ? stringRuns(body, theme)
              .map((run) => run.text ?? run.raw)
              .join('')
          : ''
        const note: SheetNote = {
          ...parseAddress(at),
          author: decodeXlsxEscapes(authors[Number(attr(el, 'authorId'))] ?? ''),
          text,
        }
        sheet.notes.push(note)
        if (!signed.has(at))
          put(`note/${at}`, 'comment', `${name}!${at}`, lines(text), {
            kind: 'note',
            sheet: name,
            note,
          })
      }
    }
    for (const half of ['header', 'footer'] as const)
      for (const [section, text] of Object.entries(sheet[half]) as [Section, string][])
        put(`${half}/${section}`, half, name, headerRuns(text), {
          kind: 'page',
          sheet: name,
          half,
          section,
        })
  }

  for (const { part } of await related(parts.workbook, 'pivotCacheDefinition')) {
    const cache = await tree(part)
    for (const el of cache ? walk(cache) : []) {
      if (!/^(?:worksheetSource|rangeSet)$/.test(localName(el))) continue
      const sheet = decode(attr(el, 'sheet') ?? '')
      const text = decode(attr(el, 'name') ?? '')
      const area = areasOf(attr(el, 'ref') ?? '')[0]
      if (area) compared.push({ sheet, area })
      // MATCH: compared, wherever the name or the table is
      else if (text) {
        const table = workbook.sheets.some(({ tables }) =>
          tables.some((each) => each.name.toLowerCase() === text.toLowerCase()),
        )
        formulas.push({
          sheet,
          area: cellArea(0, 0),
          text: `MATCH(1,${text}${table ? '[#All]' : ''})`,
        })
      }
    }
  }

  const isCompared = comparedCells(workbook, formulas, compared, lastColumn)
  const texts: Found[] = []
  const written = [...formulas.map(({ text }) => text), ...definedNames.map((each) => each.formula)]
  const literals = written
    .flatMap((text) => text.match(/"(?:[^"]|"")*"/g) ?? [])
    .join('\n')
    .toLowerCase()
  const asks =
    paths.some((path) => /vbaProject\.bin$/i.test(path)) ||
    written.some((text) => /\b(?:INDIRECT|CELL)\s*\(/i.test(text))
  // a macro or a place made of texts can name a table's column too
  const isHeader = (sheet: string, row: number, column: number) =>
    !!workbook.sheets
      .find(({ name }) => name === sheet)
      ?.tables.some(
        ({ range, headerRowCount }) =>
          headerRowCount > 0 && row === range.startRow && holdsCell(range, row, column),
      )
  const named = new Set<string>()
  for (const text of found) {
    const stays =
      text.kind === 'cell'
        ? isCompared(text.sheet, cellArea(text.row, text.column)) ||
          (asks && isHeader(text.sheet, text.row, text.column))
        : text.kind === 'name' && (asks || literals.includes(text.sheet.toLowerCase()))
    if (!stays) texts.push(text)
    else if (!named.has(`${text.place} ${text.text}`)) {
      named.add(`${text.place} ${text.text}`)
      kept.push({ place: text.place, at: text.at!, text: text.text, why: 'compared' })
    }
  }
  return { texts, kept, sheets }
}

type Tables = { range: Area; name: string; headerRowCount: number; columns: string[] }[]

const holdsCell = (area: Area, row: number, column: number) =>
  row >= area.startRow &&
  row <= area.endRow &&
  column >= area.startColumn &&
  column <= area.endColumn

/** The columns a filter with criteria picks from. */
function filtered(sheet: string, root: El, compared: { sheet: string; area: Area }[]): void {
  const filter = child(root, 'autoFilter')
  const range = filter && areasOf(attr(filter, 'ref') ?? '')[0]
  if (!range) return
  for (const column of children(filter)) {
    if (localName(column) !== 'filterColumn' || !children(column).length) continue
    const at = range.startColumn + Number(attr(column, 'colId'))
    const area = {
      startRow: range.startRow + 1,
      endRow: range.endRow,
      startColumn: at,
      endColumn: at,
    }
    compared.push({ sheet, area })
  }
}

/** What stands around a sheet's cells: rules, lists, filters, the header and the direction. */
function readRules(
  name: string,
  root: El,
  formulas: PlacedFormula[],
  compared: { sheet: string; area: Area }[],
  sheet: Sheet,
): void {
  filtered(name, root, compared)
  const rangesOf = (el: El) => {
    const own = child(el, 'sqref')
    return attr(el, 'sqref') ?? (own ? textOf(own) : '')
  }
  const compare = (ranges: string) =>
    compared.push(...areasOf(ranges).map((area) => ({ sheet: name, area })))
  for (const el of walk(root)) {
    const kind = localName(el)
    if (kind === 'sheetView') sheet.rtl ||= isOn(el, 'rightToLeft') && !!attr(el, 'rightToLeft')
    else if (kind === 'oddHeader' || kind === 'oddFooter')
      sheet[kind === 'oddHeader' ? 'header' : 'footer'] = decodeHeaderFooter(textOf(el)) ?? {}
    else if (kind === 'dataValidation') {
      const ranges = rangesOf(el)
      const own = children(el).filter((each) => /^formula[12]$/.test(localName(each)))
      if (attr(el, 'type') === 'list') {
        compare(ranges)
        // MATCH: the list's cells are compared with what is typed
        for (const each of own)
          formulas.push(...ruleFormula(name, ranges, `MATCH(1,${textOf(each)})`))
      } else for (const each of own) formulas.push(...ruleFormula(name, ranges, textOf(each)))
    } else if (kind === 'conditionalFormatting') {
      const ranges = rangesOf(el)
      for (const rule of children(el)) {
        if (localName(rule) !== 'cfRule') continue
        const type = attr(rule, 'type') ?? ''
        const texts = children(rule)
          .filter((each) => /^(?:f|formula)$/.test(localName(each)))
          .map(textOf)
        if (/Text$|^(?:beginsWith|endsWith|duplicateValues|uniqueValues)$/.test(type))
          compare(ranges)
        else if (type === 'cellIs' && texts.some((text) => !/^-?[\d.]+$/.test(text)))
          compare(ranges)
        for (const text of texts) formulas.push(...ruleFormula(name, ranges, text))
      }
    }
  }
}

/** The titles of a chart that the engine can write; one that shows a cell is the cell's text. */
function chartTitles(root: El): ['title' | 'category' | 'value', string][] {
  const chart = child(root, 'chart')
  const plot = chart && child(chart, 'plotArea')
  if (!chart || !plot) return []
  const axis = (...names: string[]) => names.map((name) => child(plot, name)).find(Boolean)
  return (
    [
      ['title', chart],
      ['category', axis('catAx', 'dateAx')],
      ['value', axis('valAx')],
    ] as const
  ).flatMap(([part, holder]) => {
    const title = holder && child(holder, 'title')
    const rich = title && all(title, 'rich')[0]
    if (!rich) return []
    const paragraphs = all(rich, 'p').map((p) => all(p, 't').map(textOf).join(''))
    return [[part, paragraphs.filter(Boolean).join(' ')]]
  })
}

function themeColors(root: El | null): string[] | undefined {
  const scheme = root && all(root, 'clrScheme')[0]
  if (!scheme) return undefined
  const colors = new Map(
    children(scheme).map((slot) => {
      const color = children(slot)[0]
      return [localName(slot), color && (attr(color, 'lastClr') ?? attr(color, 'val'))]
    }),
  )
  return 'lt1 dk1 lt2 dk2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'
    .split(' ')
    .map((slot) => `#${colors.get(slot) ?? '000000'}`)
}

// ───────────────────────────── what the editors and the CLI call

/** The workbook's texts by sheet, cells in reading order, and those that stay. */
export async function workbookTexts(
  source: EntrySource,
): Promise<{ texts: TranslatableText[]; kept: KeptText[]; sheets: string[] }> {
  const { texts, kept, sheets } = await read(source)
  return {
    sheets: sheets.map(({ name }) => name),
    texts: texts.map(({ id, place, at, text, runs }) => ({
      id,
      place,
      at,
      text,
      runs: runs.map(({ text }) => ({ text })),
    })),
    kept,
  }
}

/**
 * The edits that write `given` (translations by id) and the direction of `lang`; `tooLong` are the
 * texts Excel has no room for, which stay. Throws when an id is unknown or a text's marks are wrong.
 */
export async function workbookTextEdits(
  source: EntrySource,
  given: Readonly<Record<string, string>>,
  lang: string,
): Promise<{ edits: WorkbookTextEdits; tooLong: TranslatableText[] }> {
  const { texts, sheets } = await read(source)
  const accepted = acceptTexts(texts, given)
  const edits: WorkbookTextEdits = {
    sheets: sheets.map(({ name }) => name),
    cells: [],
    names: [],
    charts: [],
    notes: [],
    pages: [],
  }
  const tooLong: Found[] = []
  const taken = new Set(sheets.map(({ name }) => name))
  const notes = new Map<SheetNote, SheetNote>()
  const charts = new Map<string, WorkbookTextEdits['charts'][number]>()
  const pages = new Map(sheets.map((sheet) => [sheet.name, structuredClone(sheet)]))
  const longPages = new Set<string>()

  for (const text of texts) {
    const parts = accepted.get(text.id)
    if (!parts) continue
    const words = written(text.runs, parts)
    const value = words.map((run) => run.text).join('')
    if (value === (text.runs as readonly Run[]).map((run) => run.text ?? run.raw).join('')) continue
    if (text.kind === 'name') {
      taken.delete(text.sheet)
      const name = dedupeSheetName(value, taken)
      taken.add(name)
      if (name !== text.sheet) edits.names.push({ sheet: text.sheet, name })
    } else if (text.kind === 'cell') {
      if (!fitsText(value)) tooLong.push(text)
      else {
        const rich = words.some((run) => run.format) && words.map(richRun)
        const { sheet, row, column } = text
        edits.cells.push({ sheet, row, column, value, ...(rich && { rich }) })
      }
    } else if (text.kind === 'chart') {
      // the engine's own limit for a chart's titles
      if (value.length > 255) tooLong.push(text)
      else {
        const { title, axisTitles, texts = [] } = charts.get(text.chart) ?? {}
        charts.set(text.chart, {
          chartPath: text.chart,
          texts: [...texts, text],
          ...(text.part === 'title' ? { title: value } : title !== undefined && { title }),
          ...(text.part !== 'title'
            ? { axisTitles: { ...axisTitles, [text.part]: value } }
            : axisTitles && { axisTitles }),
        })
      }
    } else if (text.kind === 'note') {
      if (!fitsText(value)) tooLong.push(text)
      else notes.set(text.note, { ...text.note, text: value })
    } else {
      const page = pages.get(text.sheet)!
      const coded = words.map((run) => (run.code ? run.text : run.text.replaceAll('&', '&&')))
      page[text.half][text.section] = coded.join('')
      if (!headerFooterFits(page[text.half])) longPages.add(`${text.sheet}\n${text.half}`)
    }
  }
  for (const text of texts)
    if (text.kind === 'page' && accepted.has(text.id))
      if (longPages.has(`${text.sheet}\n${text.half}`)) tooLong.push(text)
  edits.charts = [...charts.values()]
  const rtl = isRtlLang(lang)
  for (const sheet of sheets) {
    const changed = sheet.notes.flatMap((note) => notes.get(note) ?? [])
    if (changed.length)
      edits.notes.push({
        sheet: sheet.name,
        notes: sheet.notes.map((note) => notes.get(note) ?? note),
        changed,
      })
    const page = pages.get(sheet.name)!
    const halves = (['header', 'footer'] as const).filter(
      (half) =>
        JSON.stringify(page[half]) !== JSON.stringify(sheet[half]) &&
        !longPages.has(`${sheet.name}\n${half}`),
    )
    if (halves.length || (sheet.rtl !== rtl && sheet.cells))
      edits.pages.push({
        sheet: sheet.name,
        ...Object.fromEntries(halves.map((half) => [half, page[half]])),
        ...(sheet.rtl !== rtl && sheet.cells && { rightToLeft: rtl }),
      })
  }
  return { edits, tooLong }
}

/** The edits as a save takes them: it renames first, so that the rest names the final sheets. */
export function workbookTextPlan({
  sheets,
  cells,
  names,
  charts,
  notes,
  pages,
}: WorkbookTextEdits): {
  cells: CellEdit[]
  sheets: SheetEditPlan | undefined
  chartEdits: WorkbookChartEdit[]
  noteStates: SheetNoteState[]
  pageSetupStates: SheetPageSetupState[]
} {
  const now = new Map(names.map(({ sheet, name }) => [sheet, name]))
  const named = (sheet: string) => now.get(sheet) ?? sheet
  return {
    cells: cells.map(({ sheet, row, column, value, rich }) => ({
      sheetName: named(sheet),
      row,
      column,
      writeValue: true,
      cell: { value },
      ...(rich && { rich }),
    })),
    sheets: names.length
      ? {
          renames: names.map(({ sheet, name }) => ({ sheetName: sheet, newName: name })),
          additions: [],
          removals: [],
          order: sheets.map(named),
        }
      : undefined,
    chartEdits: charts.map(({ texts: _, ...edit }) => edit),
    noteStates: notes.map(({ sheet, notes }) => ({ sheetName: named(sheet), notes })),
    pageSetupStates: pages.map(({ sheet, ...page }) => ({ sheetName: named(sheet), ...page })),
  }
}

/** A text of a cell is never read as a formula, whatever it starts with. */
const fitsText = (value: string) => fitsCell(`'${value.slice(1)}`)

interface Written {
  text: string
  format?: RunFormat | undefined
  /** an atom's own characters */
  code?: true
}
const written = (runs: readonly Run[], parts: readonly TranslatedPart[]): Written[] =>
  parts.map(({ run, text }) => {
    const { raw, format, text: own = '' } = runs[run]!
    return raw === undefined ? { text: text ?? own, format } : { text: raw, code: true }
  })

const PLAIN: RunFormat = { bold: false, italic: false, underline: false, strikethrough: false }
/** a line break takes the format of a run without one */
const richRun = ({ text, format }: Written): WorkbookRichRun => ({ ...(format ?? PLAIN), text })
