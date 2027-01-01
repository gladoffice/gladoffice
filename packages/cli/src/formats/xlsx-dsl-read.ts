// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Reading workbook metadata, pivots, notes and names, and diffing cells into a sheet plan and style edits (xlsx-dsl.ts).
import {
  formatAddress,
  parseAddress,
  parseRange,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { ChangePlan, WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type {
  CellFormatPatch,
  FillPatch,
  StyleColorInput,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import {
  normalizeStyleColor,
  type FillSpec,
  type StyleColor,
} from '@gladoffice/xlsx-gateway/domain/style-color'
import { sameCell } from './xlsx-gateway-wire'
import { workbookDate1904 } from '@gladoffice/xlsx-gateway/glad/xlsx-workbook-xml'
import { lazyEntrySource } from '@gladoffice/xlsx-gateway/glad/basic-workbook'
import type { CellEdit, EntrySource } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  parseRelationships,
  type SheetEditPlan,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { columnsOf } from '@gladoffice/xlsx-gateway/glad/filter-parts'
import {
  sourceArea,
  sourceColumns,
  usedSourceFields,
} from '@gladoffice/xlsx-gateway/glad/pivot-fields'
import { parsePivotDefinition } from '@gladoffice/xlsx-gateway/gateway/xlsx-pivot'
import { pageGrid, pivotBlock, pivotCells } from '@gladoffice/xlsx-gateway/glad/pivot-place'
import {
  pivotCacheReadsFromTable,
  sourcesOnSheet,
} from '@gladoffice/xlsx-gateway/glad/pivot-sources'
import { sheetChild } from '@gladoffice/xlsx-gateway/glad/sheet-children'
import { spillsDynamicArray } from '@gladoffice/xlsx-gateway/glad/spill-rule'
import { partsNamedBy } from '@gladoffice/xlsx-gateway/glad/save-parts'
import { workbookParts } from '@gladoffice/xlsx-gateway/glad/workbook-parts'
import { resolveRelTarget } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type { DefinedNameEntry } from '@gladoffice/xlsx-gateway/gateway/xlsx-defined-names'
import { xmlTags } from '@gladoffice/platform/xml-tag'
import { parseLegacyComments } from '@gladoffice/xlsx-gateway/gateway/xlsx-threaded-comments'
import type { WorkbookStyleEdit } from '@gladoffice/xlsx-gateway/shared/edit-schemas'
import { sheetOpDiagnostic } from '@gladoffice/sheets-core/op-catalog'
import { closestField } from '@gladoffice/platform/op-catalog'
import { shiftBounds, shiftsAfter, type BatchOp } from './xlsx-batch-order'
import type { PivotOnSheet } from './xlsx-gateway-payloads'
import type { FileTable, SheetFileState, SheetTabOps, WorkbookFileState } from './xlsx-gateway-ops'

interface WorkbookMeta extends WorkbookFileState {
  activeSheet: string | null
  merges: Map<string, string[]>
}

/**
 * What readBasicWorkbook does not surface but the payloads need: the active
 * tab, merged ranges, and the per-sheet state the gateway rewrites as a whole
 * (rules, filter, notes) so existing content is carried or the op refused.
 */
export async function readWorkbookMeta(source: Buffer | EntrySource): Promise<WorkbookMeta> {
  // GladOffice: the gateway's own entries (names normalised as its reader and writer see
  // them) and its one resolver, so the metadata describes the parts the save edits
  // (Codex reviews 13 and 14)
  const entries = Buffer.isBuffer(source) ? await lazyEntrySource(source) : source
  const parts = await workbookParts(entries, { read: true })
  const file: PartFile = async (path) => {
    const entry = parts.entry(path)
    return entry === undefined ? undefined : entries.readText(entry)
  }
  const workbook = (await file(parts.workbook)) ?? ''
  const sheets = parts.names.map((name) => ({ name, path: parts.sheets.get(name) }))
  const active = Number(/<workbookView\b[^>]*\bactiveTab="(\d+)"/.exec(workbook)?.[1] ?? 0)
  const merges = new Map<string, string[]>()
  const states = new Map<string, SheetFileState>()
  const tables: FileTable[] = []
  const caches = await Promise.all(
    [...(await partsNamedBy(entries, 'pivotCacheDefinition'))].map((path) =>
      entries.readText(path),
    ),
  )
  for (const sheet of sheets) {
    if (!sheet.path) continue
    const xml = await file(sheet.path)
    if (!xml) continue
    const own = await readTables(file, sheet.name, sheet.path)
    tables.push(...own)
    const refs = [...xml.matchAll(/<mergeCell\b[^>]*\bref="([^"]+)"/g)].map((m) => m[1]!)
    if (refs.length) merges.set(sheet.name, refs)
    const filter = sheetChild(xml, 'autoFilter')
    states.set(sheet.name, {
      conditionalFormats: (xml.match(/<conditionalFormatting\b/g) ?? []).length,
      validated: /dataValidation\b/.test(xml),
      filters: [
        { filterXml: filter },
        ...own.map(({ name, filterXml }) => ({ table: name, filterXml })),
      ].flatMap(({ filterXml, ...table }) => {
        const ref = /\bref="([^"]+)"/.exec(filterXml ?? '')?.[1]
        const columns = columnsOf(filterXml ?? '').filter(({ criteria }) => criteria !== '')
        return ref
          ? {
              ...table,
              range: parseRange(ref),
              columns: columns.map(({ id, criteria }) => ({ colId: id, file: criteria })),
            }
          : []
      }),
      tables: own.map((table) => ({ ...table, range: table.area })),
      hiddenRows: [...xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*\bhidden="(?:1|true)"/g)].map(
        (m) => Number(m[1]) - 1,
      ),
      ...outlineLevels(xml),
      // a password beside protection that is off guards nothing
      passwordProtected:
        /<(?:[\w.-]+:)?sheetProtection\b(?=[^>]*\ssheet=["'](?:1|true)["'])[^>]*\s(?:password|hashValue)\s*=/.test(
          xml,
        ),
      ...(await readAnnotations(file, sheet.path, sheetChild(xml, 'hyperlinks'))),
      // a formula's #SPILL! has a number too: its cell makes it again
      richCells: (xml.match(/<c\b[^>]*\svm="\d+"[^>]*>(?!<f\b)/g) ?? []).map((cell) =>
        parseRange(/\sr="([A-Z]+\d+)"/.exec(cell)?.[1] ?? 'A1'),
      ),
      arrays: [
        ...xml.matchAll(/<f\b(?=[^>]*\st="(?:array|dataTable)")[^>]*\sref="([^"]+)"[^>]*>([^<]*)/g),
      ].map(([, ref, text]) => ({ range: parseRange(ref!), spills: spillsDynamicArray(text!) })),
      pivots: await readPivots(file, sheet.path),
      feedsPivot: caches.some(
        (cache) =>
          sourcesOnSheet(cache, sheet.name).length > 0 ||
          pivotCacheReadsFromTable(cache, new Set(own.map(({ name }) => name.toLowerCase()))),
      ),
    })
  }
  const tableNames: string[] = []
  for (const path of (await entries.paths()).filter((f) => /^xl\/tables\/[^/]+\.xml$/.test(f))) {
    const xml = await entries.readText(path)
    const root = /<table\b[^>]*>/.exec(xml)?.[0] ?? ''
    for (const [, name] of root.matchAll(/\s(?:displayName|name)="([^"]+)"/g))
      tableNames.push(unescapeXml(name!))
  }
  return {
    activeSheet: sheets[active]?.name ?? sheets[0]?.name ?? null,
    merges,
    order: sheets.map((s) => s.name),
    definedNames: readDefinedNames(workbook),
    tableNames,
    tables,
    sheets: states,
    date1904: workbookDate1904(workbook),
  }
}

/** The outline levels the worksheet's rows and columns carry (groupRows / groupCols start from them). */
function outlineLevels(xml: string): {
  rowOutline: Map<number, number>
  colOutline: Map<number, number>
} {
  const rowOutline = new Map<number, number>()
  for (const m of xml.matchAll(/<row\b([^>]*)>/g)) {
    const row = /\br="(\d+)"/.exec(m[1]!)?.[1]
    const level = Number(/\boutlineLevel="(\d+)"/.exec(m[1]!)?.[1] ?? 0)
    if (row !== undefined && level > 0) rowOutline.set(Number(row) - 1, level)
  }
  const colOutline = new Map<number, number>()
  for (const m of xml.matchAll(/<col\b([^>]*?)\/?>/g)) {
    const min = Number(/\bmin="(\d+)"/.exec(m[1]!)?.[1] ?? 0)
    const max = Number(/\bmax="(\d+)"/.exec(m[1]!)?.[1] ?? min)
    const level = Number(/\boutlineLevel="(\d+)"/.exec(m[1]!)?.[1] ?? 0)
    if (min > 0 && level > 0)
      for (let col = min; col <= max; col += 1) colOutline.set(col - 1, level)
  }
  return { rowOutline, colOutline }
}

/** A part of the workbook by its path, letter case ignored (WorkbookParts.entry). */
type PartFile = (path: string) => Promise<string | undefined>

/** The Excel tables of the worksheet: name, area, header and totals rows, column names. */
async function readTables(
  file: PartFile,
  sheetName: string,
  sheetPath: string,
): Promise<FileTable[]> {
  const rels = await file(sheetPath.replace(/([^/]+)$/, '_rels/$1.rels'))
  if (!rels) return []
  const out: FileTable[] = []
  for (const rel of parseRelationships(rels)) {
    if (!/\/table$/.test(rel.type) || rel.external) continue
    const xml = await file(resolveRelTarget(sheetPath, rel.target))
    const open = xml && /<table\b[^>]*>/.exec(xml)?.[0]
    const name = open && /\b(?:displayName|name)="([^"]+)"/.exec(open)?.[1]
    const ref = open && /\bref="([^"]+)"/.exec(open)?.[1]
    if (!xml || !open || !name || !ref) continue
    const area = parseRange(ref)
    const columns = [...xml.matchAll(/<tableColumn\b[^>]*?(?:\/>|>[\s\S]*?<\/tableColumn>)/g)]
    out.push({
      sheetName,
      name: unescapeXml(name),
      area,
      calculated: columns.flatMap(([column], i) =>
        column.includes('<calculatedColumnFormula') ? [area.startColumn + i] : [],
      ),
      headerRows: Number(/\bheaderRowCount="(\d+)"/.exec(open)?.[1] ?? 1),
      totalsRows: Number(/\btotalsRowCount="(\d+)"/.exec(open)?.[1] ?? 0),
      columns: [...xml.matchAll(/<tableColumn\b[^>]*?\bname="([^"]*)"/g)].map((m) =>
        unescapeXml(m[1]!),
      ),
      filterXml: sheetChild(xml, 'autoFilter'),
    })
  }
  return out
}

/** Name and output area of every pivot table anchored on the worksheet. */

async function readPivots(file: PartFile, sheetPath: string): Promise<PivotOnSheet[]> {
  const relsPath = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels')
  const rels = await file(relsPath)
  if (!rels) return []
  const out: PivotOnSheet[] = []
  for (const rel of parseRelationships(rels)) {
    if (!/\/pivotTable$/.test(rel.type) || rel.external) continue
    const path = resolveRelTarget(sheetPath, rel.target)
    const xml = await file(path)
    if (!xml) continue
    const name = /<pivotTableDefinition\b[^>]*\bname="([^"]*)"/.exec(xml)?.[1]
    const ref = /<location\b[^>]*\bref="([^"]+)"/.exec(xml)?.[1]
    if (name && ref)
      out.push({
        name: unescapeXml(name),
        range: pivotBlock(ref, xml),
        stored: { path, cells: pivotCells(parseRange(ref), pageGrid(xml)) },
        source: await readPivotSource(file, path, xml),
      })
  }
  return out
}

async function readPivotSource(
  file: PartFile,
  path: string,
  xml: string,
): Promise<PivotOnSheet['source']> {
  const rels = await file(path.replace(/([^/]+)$/, '_rels/$1.rels'))
  const cache = parseRelationships(rels ?? '').find(({ type }) =>
    type.endsWith('/pivotCacheDefinition'),
  )
  const cacheXml = cache && (await file(resolveRelTarget(path, cache.target)))
  if (!cacheXml) return undefined
  try {
    const definition = parsePivotDefinition(xml, cacheXml)
    return {
      sheet: definition.sourceSheet,
      ref: definition.sourceRef,
      table: definition.sourceName,
      fields: definition.fields.flatMap(({ name, formula }) =>
        formula === undefined ? [name] : [],
      ),
      used: usedSourceFields(definition),
    }
  } catch {
    // the save says what it cannot do with such a PivotTable
    return undefined
  }
}

async function readAnnotations(file: PartFile, sheetPath: string, xml: string | undefined) {
  const relsPath = sheetPath.replace(/([^/]+)$/, '_rels/$1.rels')
  const rels = parseRelationships((await file(relsPath)) ?? '')
  const links = new Map<string, string>()
  if (xml) {
    const urls = new Map(rels.filter((r) => r.external).map((r) => [r.id, r.target]))
    for (const tag of xmlTags(xml)) {
      if (tag.local !== 'hyperlink' || tag.kind !== 'start') continue
      const attrs = new Map(tag.attributes.map((a) => [a.name, a.value]))
      const ref = attrs.get('ref')!
      const location = attrs.get('location')
      const target = urls.get(attrs.get('r:id')) ?? (location && '#' + location)
      if (target && !ref.includes(':')) links.set(ref, target)
    }
  }
  const rel = rels.find((r) => /\/comments$/.test(r.type))
  const comments = rel && (await file(resolveRelTarget(sheetPath, rel.target)))
  const notes = [...parseLegacyComments(comments ?? '')].map(([ref, note]) => ({
    ...parseAddress(ref),
    ...note,
  }))
  return { links, notes }
}

/** Modeled names only: Excel's `_xlnm.*` built-ins and hidden names stay in the file untouched. */
function readDefinedNames(workbookXml: string): DefinedNameEntry[] {
  const out: DefinedNameEntry[] = []
  for (const m of workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)) {
    const attrs = m[1]!
    const name = unescapeXml(/\bname="([^"]*)"/.exec(attrs)?.[1] ?? '')
    if (!name || name.startsWith('_xlnm') || /\bhidden="(?:1|true)"/.test(attrs)) continue
    const local = /\blocalSheetId="(\d+)"/.exec(attrs)?.[1]
    out.push({
      name,
      formula: unescapeXml(m[2]!),
      ...(local === undefined ? {} : { sheetIndex: Number(local) }),
    })
  }
  return out
}

function unescapeXml(text: string): string {
  return text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

/** Relationship targets come absolute ("/xl/…"), package-relative ("xl/…") or relative to xl/. */
export function diffCells(
  before: WorkbookSnapshot,
  after: WorkbookSnapshot,
  namesById: Map<string, string>,
): CellEdit[] {
  const out: CellEdit[] = []
  const previous = new Map(before.sheets.map((s) => [s.id, s]))
  for (const sheet of after.sheets) {
    const sheetName = namesById.get(sheet.id) ?? sheet.name
    const prior = previous.get(sheet.id)
    const addresses = new Set([...Object.keys(sheet.cells), ...Object.keys(prior?.cells ?? {})])
    for (const address of addresses) {
      const a = sheet.cells[address]
      const b = prior?.cells[address]
      if (sameCell(a, b)) continue
      const { row, column } = parseAddress(address)
      out.push({
        sheetName,
        row,
        column,
        writeValue: true,
        cell: a
          ? { value: a.value, error: a.error, ...(a.formula ? { formula: a.formula } : {}) }
          : { value: null },
      })
    }
  }
  return out
}

export function buildSheetPlan(
  before: WorkbookSnapshot,
  after: WorkbookSnapshot,
  renames: SheetEditPlan['renames'],
  tabs: SheetTabOps,
  fileOrder: string[],
): SheetEditPlan | undefined {
  const beforeIds = new Set(before.sheets.map((s) => s.id))
  const afterIds = new Set(after.sheets.map((s) => s.id))
  const additions = [
    ...after.sheets.filter((s) => !beforeIds.has(s.id)).map((s) => ({ name: s.name })),
    ...tabs.duplicates.map((d) => ({ name: d.name, sourceSheetName: d.source })),
  ]
  const removals = before.sheets.filter((s) => !afterIds.has(s.id)).map((s) => s.name)
  if (
    additions.length === 0 &&
    removals.length === 0 &&
    renames.length === 0 &&
    tabs.moves.length === 0 &&
    tabs.hidden.length === 0
  ) {
    return undefined
  }
  const renamed = new Map(renames.map((r) => [r.sheetName, r.newName]))
  const finalName = (original: string) => renamed.get(original) ?? original
  const order = [
    ...fileOrder.filter((n) => !removals.includes(n)).map(finalName),
    ...additions.map((a) => a.name),
  ]
  // moves and visibility name sheets by their final names
  for (const move of tabs.moves) {
    const current = move.name
    const at = order.indexOf(current)
    if (at < 0) continue
    order.splice(at, 1)
    order.splice(Math.min(move.position - 1, order.length), 0, current)
  }
  return {
    renames,
    additions,
    removals,
    order,
    ...(tabs.hidden.length
      ? { hiddenChanges: tabs.hidden.map((h) => ({ sheetName: h.name, hidden: h.hidden })) }
      : {}),
    orderChanged: tabs.moves.length > 0,
  }
}

/** Which sides of a cell lie on its range's outer edge ('outline' borders draw only those). */
interface RangeEdges {
  Top: boolean
  Bottom: boolean
  Left: boolean
  Right: boolean
}

const ALL_EDGES: RangeEdges = { Top: true, Bottom: true, Left: true, Right: true }

/** DSL format patch → the gateway's style delta (the app does this via Univer's style model). */
export function patchToStyleEdit(p: CellFormatPatch, edges = ALL_EDGES): WorkbookStyleEdit {
  const out: Record<string, unknown> = {}
  for (const k of ['bold', 'italic', 'underline', 'strikethrough', 'wrapText'] as const) {
    if (p[k] !== undefined) out[k] = p[k] ?? false
  }
  // a plain underline: true is single, also over a double one set earlier in the batch
  if (p.underline || p.underlineStyle !== undefined) {
    out.underline = true
    out.underlineStyle = p.underlineStyle ?? 'single'
  }
  // a later alignment without the flag drops it, as the app does
  if (p.justifyLastLine !== undefined) out.justifyLastLine = p.justifyLastLine
  else if (p.horizontalAlign !== undefined) out.justifyLastLine = false
  if (p.locked !== undefined) out.protectionLocked = p.locked
  if (p.hidden !== undefined) out.protectionHidden = p.hidden
  if (p.fontFamily) out.fontFamily = p.fontFamily
  if (typeof p.fontSize === 'number') out.fontSize = p.fontSize
  if (p.fontColor !== undefined) out.fontColor = styleColor(p.fontColor)
  if (p.fill !== undefined) out.fill = p.fill === null ? null : fillSpec(p.fill)
  else if (p.fillColor !== undefined) out.fillColor = styleColor(p.fillColor)
  if (p.numberFormat !== undefined) out.numberFormat = p.numberFormat ?? 'General'
  if (p.horizontalAlign !== undefined) out.horizontalAlignment = p.horizontalAlign
  if (p.verticalAlign !== undefined) out.verticalAlignment = p.verticalAlign
  if (p.indent !== undefined) out.indent = p.indent ?? 0
  if (p.textRotation !== undefined) {
    const r = p.textRotation
    // DSL: -90 (clockwise) … 90 (counterclockwise) or 'vertical'; OOXML: 0-90 ccw, 91-180 = clockwise + 90, 255 stacked
    out.textRotation = r === null ? 0 : r === 'vertical' ? 255 : r >= 0 ? r : 90 - r
  }
  if (p.border) {
    const edge =
      p.border.type === 'none'
        ? null
        : {
            style: p.border.style ?? 'thin',
            ...(p.border.color ? { color: normalizeStyleColor(p.border.color) } : {}),
          }
    // the caller passes the cell's outer edges for outline and one side: those draw on the
    // range's outer edge only, as the app and the ribbon do
    const sides: (keyof RangeEdges)[] = ['all', 'none', 'outline'].includes(p.border.type)
      ? ['Top', 'Bottom', 'Left', 'Right']
      : [(p.border.type[0]!.toUpperCase() + p.border.type.slice(1)) as keyof RangeEdges]
    for (const side of sides) if (edges[side]) out[`border${side}`] = edge
  }
  return out as WorkbookStyleEdit
}

// fill and fillColor share one xf slot and the stylesheet prefers fill, so a later
// patch must evict the other key instead of sitting beside it
export function mergeStyleEdits(
  base: WorkbookStyleEdit,
  patch: WorkbookStyleEdit,
): WorkbookStyleEdit {
  const merged = { ...base, ...patch }
  if (patch.fill !== undefined) delete merged.fillColor
  else if (patch.fillColor !== undefined) delete merged.fill
  return merged
}

function styleColor(color: StyleColorInput | null): StyleColor | null {
  return color === null ? null : normalizeStyleColor(color)
}

function fillSpec(fill: FillPatch): FillSpec {
  if ('gradient' in fill) {
    return {
      gradient: {
        ...fill.gradient,
        stops: fill.gradient.stops.map((stop) => ({
          position: stop.position,
          color: normalizeStyleColor(stop.color),
        })),
      },
    }
  }
  return {
    pattern: fill.pattern,
    fg: normalizeStyleColor(fill.fg),
    ...(fill.bg === undefined ? {} : { bg: normalizeStyleColor(fill.bg) }),
  }
}

export function describeError(err: unknown): string {
  if (err && typeof err === 'object' && 'issues' in err) {
    const issues = (err as { issues: { path: (string | number)[]; message: string }[] }).issues
    // every op is rehearsed alone, so operations.0 is the position in that one-op batch, not the caller's
    return issues
      .map((i) => {
        const path =
          i.path[0] === 'operations' && typeof i.path[1] === 'number' ? i.path.slice(2) : i.path
        return `${path.join('.') || (i.path.length ? 'op' : 'batch')}: ${sheetOpDiagnostic(i.message)}`
      })
      .join('; ')
  }
  return sheetOpDiagnostic(err instanceof Error ? err.message : String(err))
}

/** A value outside a field's choices (`operator: "less"`): the choice it likely means. */
export function enumGuess(err: unknown, op: unknown): string | undefined {
  const issues = (err as { issues?: { code?: string; path: PropertyKey[]; values?: unknown[] }[] })
    .issues
  for (const issue of issues ?? []) {
    if (issue.code !== 'invalid_value' || !issue.values) continue
    const value = issue.path.reduce<unknown>(
      (at, key) =>
        at && typeof at === 'object' ? (at as Record<PropertyKey, unknown>)[key] : undefined,
      op,
    )
    if (typeof value === 'string') return closestField(value, issue.values.map(String))
  }
  return undefined
}

/** Why `plan` cannot follow a picture that an earlier op places in a cell: the save puts pictures in
 *  after the contents. */
export function pictureCovered(
  before: readonly Record<string, unknown>[],
  plan: ChangePlan,
): string | undefined {
  const placed = before.find(
    (op) =>
      op.op === 'addImage' &&
      op.placement === 'inCell' &&
      plan.cellChanges.some(
        ({ sheetId, address }) =>
          sheetId === op.sheetId && address === areaText(parseRange(String(op.anchorCell))),
      ),
  )
  return (
    placed &&
    `it writes into ${String(placed.anchorCell)}, where an earlier addImage of this batch places a picture; leave one of them out`
  )
}

/** Which PivotTables use a column that `op` deletes, where the batch's earlier ops left it. */
export function usedByPivots(
  meta: WorkbookMeta,
  before: readonly BatchOp[],
  op: BatchOp,
  names: Readonly<Record<string, string>>,
  file: WorkbookSnapshot,
): string | undefined {
  const name = names[String(op.sheetId)]?.toLowerCase()
  const cells = file.sheets.find((sheet) => sheet.name.toLowerCase() === name)?.cells ?? {}
  const { start, delta } = shiftsAfter([op], -1, op.sheetId)[0]!
  const earlier = shiftsAfter(before, -1, op.sheetId)
  const lost = [...meta.sheets.values()].flatMap(({ pivots }) =>
    pivots.flatMap(({ name: pivot, source }) => {
      if (!source) return []
      const table = meta.tables.find(
        (one) => one.name.toLowerCase() === source.table?.toLowerCase(),
      )
      if ((table?.sheetName ?? source.sheet).toLowerCase() !== name) return []
      const area = table?.area ?? sourceArea(source.ref)
      const header = Array.from(
        { length: area.endColumn - area.startColumn + 1 },
        (_, at) => cells[formatAddress(area.startRow, area.startColumn + at)]?.value,
      )
      const fields = sourceColumns(source.fields, header).flatMap((column, number) => {
        if (column === null || !source.used.has(number)) return []
        const field = source.fields[number]!
        const at = area.startColumn + column
        const now = shiftBounds({ ...area, startColumn: at, endColumn: at }, earlier)
        return now && now.startColumn >= start && now.startColumn < start - delta ? [field] : []
      })
      return fields.length > 0 ? [`PivotTable "${pivot}" uses ${fields.join(', ')}`] : []
    }),
  )
  return lost.length > 0 ? lost.join('; ') : undefined
}
