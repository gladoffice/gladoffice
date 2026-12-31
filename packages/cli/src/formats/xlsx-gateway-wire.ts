// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { ResponseTooLargeError, fetchRemoteImage, readBodyCapped } from '../remote-image'
import {
  cellMover,
  holds,
  moveFormula,
  moveLocation,
  offsetFormula,
  ownCell,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import type { SheetOperation } from '@gladoffice/sheets-core/op-catalog'
import type { SheetNote } from '@gladoffice/xlsx-gateway/gateway/xlsx-notes'
import {
  formatAddress,
  parseAddress,
  parseRange,
  columnLabel,
  type RangeBounds,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { cfScaleRule } from '@gladoffice/sheets-core/cf-scale-rules'
import { displayText } from '@gladoffice/sheets-core/display-text'
import { customFiltersMatch, type CustomFilters } from '@gladoffice/sheets-core/filter-conditions'
import { criterionTest, type SheetFilter } from '@gladoffice/sheets-core/sheet-filters'
import {
  copySourceOffset,
  copyTargetBounds,
  matchableCellText,
  type WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type {
  CellState,
  WorkbookSnapshot,
  WorksheetState,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { CfWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import type { ChartAdd, DrawingAnchor } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type {
  SheetHyperlinkEdits,
  SheetStructuralOps,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { assertAllowed, type PathContext } from '../fs'
import { classifyOpError } from '../op-errors'
import { CliError, EXIT } from '../result'
import { imageSize } from './image-size'
import type { cellAfter } from './xlsx-batch-order'
import type { FileFilter, SheetFileState } from './xlsx-gateway-payloads'
import { officePicture } from './picture-convert'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** `file` is a criterion as the file writes it */
export type FilterColumn = { values: string[] } | { customs: CustomFilters } | { file: string }
export type FilterDraft = SheetFilter & {
  columns: Map<number, FilterColumn>
  /** taken off in this batch */
  off?: boolean
  /** the last op of the batch that changes or reapplies it */
  changedBy?: number
}

export const fileFilterDraft = ({ columns, ...filter }: FileFilter): FilterDraft => ({
  ...filter,
  columns: new Map(columns.map(({ colId, ...one }) => [colId, one])),
})

export const sharesRows = ({ range }: FilterDraft, { startRow, endRow }: RangeBounds): boolean =>
  startRow <= range.endRow && range.startRow <= endRow

/** Whether a criterion hides rows for a reason other than a value: a colour, an icon. */
export const isUnread = ({ columns }: FilterDraft): boolean =>
  [...columns.values()].some(
    (one) =>
      'file' in one &&
      !/^\s*<(?:\w+:)?(?:filters|customFilters|dynamicFilter|top10)\b/.test(one.file),
  )

export function sameCell(a: CellState | undefined, b: CellState | undefined): boolean {
  const av = a?.value ?? null
  const bv = b?.value ?? null
  return av === bv && a?.error === b?.error && (a?.formula ?? null) === (b?.formula ?? null)
}

/** `Sheet!A1` for every cell whose value or formula differs between the snapshots */
export function editedCells(
  before: WorkbookSnapshot,
  after: WorkbookSnapshot,
  name: (sheetId: string) => string,
): string[] {
  const out: string[] = []
  for (const sheet of after.sheets) {
    const was = before.sheets.find((s) => s.id === sheet.id)?.cells ?? {}
    for (const address of new Set([...Object.keys(was), ...Object.keys(sheet.cells)])) {
      if (!sameCell(was[address], sheet.cells[address])) out.push(`${name(sheet.id)}!${address}`)
    }
  }
  return out
}

export function pushHidden(
  map: Map<string, SheetStructuralOps['ops'][number][]>,
  sheet: string,
  op: SheetStructuralOps['ops'][number],
): void {
  map.set(sheet, [...(map.get(sheet) ?? []), op])
}

export function frame(row: number, column: number, rows: number, columns: number): DrawingAnchor {
  return {
    fromRow: row,
    fromColumn: column,
    fromRowOffset: 0,
    fromColumnOffset: 0,
    toRow: row + rows,
    toColumn: column + columns,
    toRowOffset: 0,
    toColumnOffset: 0,
  }
}

/** Internal references ("Sheet1!A1") become '#'-anchors; anything with a scheme is an external URL. */
export function linkTarget(target: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return target
  return target.includes('!') ? `#${target}` : target
}

export function copyName(source: string, taken: Set<string>): string {
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`
    const candidate = `${source.slice(0, 31 - suffix.length)}${suffix}`
    if (!taken.has(candidate)) return candidate
  }
}

/** Rows of the filter span whose text is not among a column's checked values; like Excel's re-filter, the span's earlier hidden state is recomputed. */
export function filteredRows(
  draft: FilterDraft,
  sheet: WorksheetState | undefined,
  date1904: boolean,
): number[] {
  const out = new Set<number>()
  for (const [colId, criteria] of draft.columns) {
    const wanted =
      'values' in criteria ? new Set(criteria.values.map((v) => matchableCellText(v))) : null
    const test = 'file' in criteria ? criterionTest(criteria.file, date1904) : null
    // the file lists texts as they are shown
    const listed = 'file' in criteria && /^\s*<filters\b/.test(criteria.file)
    const column = draft.range.startColumn + colId
    for (let r = draft.range.startRow + 1; r <= draft.range.endRow; r++) {
      const address = `${columnLabel(column)}${r + 1}`
      const cell = sheet?.cells[address]
      const value = (cell?.value ?? null) as string | number | boolean | null
      const shown = () => displayText(value, sheet?.styles?.[address]?.numberFormat, date1904)
      const kept = test
        ? test(value) || (listed && test(shown()))
        : 'customs' in criteria
          ? customFiltersMatch(criteria.customs, value)
          : wanted!.has(matchableCellText(value))
      if (!kept) out.add(r)
    }
  }
  return [...out].sort((a, b) => a - b)
}

type CfRule = Extract<WorkbookOperation, { op: 'add_conditional_format' }>['rule']

/** DSL rule → the Univer rule model the gateway serializes (what the editor would have built). */
export function cfWireRule(rule: CfRule, bounds: RangeBounds): CfWireRule {
  const base = { ranges: [bounds], stopIfTrue: false }
  if (rule.kind === 'colorScale' || rule.kind === 'dataBar' || rule.kind === 'iconSet') {
    return { ...base, rule: cfScaleRule(rule) }
  }
  const style: Record<string, unknown> = {}
  if (rule.format.fillColor !== undefined) style.bg = { rgb: rule.format.fillColor }
  if (rule.format.fontColor !== undefined) style.cl = { rgb: rule.format.fontColor }
  if (rule.format.bold) style.bl = 1
  if (rule.format.italic) style.it = 1
  const highlight = (fields: Record<string, unknown>) => ({
    ...base,
    rule: { type: 'highlightCell', style, ...fields },
  })
  switch (rule.kind) {
    case 'number':
      return highlight({
        subType: 'number',
        operator: rule.operator,
        value:
          rule.operator === 'between' || rule.operator === 'notBetween'
            ? [rule.value, rule.value2 ?? rule.value]
            : rule.value,
      })
    case 'text':
      return highlight({
        subType: 'text',
        operator: {
          contains: 'containsText',
          notContains: 'notContainsText',
          beginsWith: 'beginsWith',
          endsWith: 'endsWith',
        }[rule.operator],
        value: rule.text,
      })
    case 'blank':
      return highlight({
        subType: 'text',
        operator: rule.blank ? 'containsBlanks' : 'notContainsBlanks',
      })
    case 'duplicate':
      return highlight({ subType: rule.unique ? 'uniqueValues' : 'duplicateValues' })
    case 'top10':
      return highlight({
        subType: 'rank',
        value: rule.rank,
        isPercent: rule.percent === true,
        isBottom: rule.bottom === true,
      })
    case 'formula':
      return highlight({ subType: 'formula', value: rule.formula })
  }
}

/** The chart the in-memory workbook built for addChart → the gateway's chart part input (the app's toSaveVisualAdds). */
export function chartAddFromVisual(chart: ChartVisualState): ChartAdd | null {
  const types = chart.chartTypes
  const chartType: ChartAdd['chartType'] | null =
    types.includes('barChart') && types.includes('lineChart')
      ? 'combo'
      : types.includes('pieChart')
        ? 'pie'
        : types.includes('doughnutChart')
          ? 'doughnut'
          : types.includes('scatterChart')
            ? 'scatter'
            : types.includes('radarChart')
              ? 'radar'
              : types.includes('lineChart')
                ? 'line'
                : types.includes('areaChart')
                  ? 'area'
                  : types.includes('barChart')
                    ? chart.barDirection === 'bar'
                      ? 'bar'
                      : 'column'
                    : null
  if (chartType === null) return null
  const axisTitles = {
    ...(chart.axisTitles?.category ? { category: chart.axisTitles.category } : {}),
    ...(chart.axisTitles?.value ? { value: chart.axisTitles.value } : {}),
  }
  return {
    chartType,
    title: chart.title,
    series: chart.series.map((s) => ({
      name: s.name,
      categories: s.categories,
      values: s.values,
      ...(s.valuesRef === undefined ? {} : { valuesRef: s.valuesRef }),
      ...(s.categoriesRef === undefined ? {} : { categoriesRef: s.categoriesRef }),
      ...(s.color === undefined ? {} : { color: s.color }),
    })),
    ...(chart.legend === undefined ? {} : { legend: chart.legend }),
    ...(chart.dataLabels === undefined
      ? {}
      : {
          dataLabels:
            chart.dataLabels === 'category-value-percent' ? 'category-percent' : chart.dataLabels,
        }),
    ...(chart.dataLabelPosition === undefined
      ? {}
      : { dataLabelPosition: chart.dataLabelPosition }),
    ...(Object.keys(axisTitles).length === 0 ? {} : { axisTitles }),
    ...(chart.grouping === undefined ? {} : { grouping: chart.grouping }),
    ...(chart.gridlines === undefined ? {} : { gridlines: chart.gridlines }),
    ...(chart.valueAxis === undefined ? {} : { valueAxis: chart.valueAxis }),
    ...(chart.gapWidthPct === undefined ? {} : { gapWidthPct: Math.round(chart.gapWidthPct) }),
    ...(chart.holeSizePct === undefined ? {} : { holeSizePct: Math.round(chart.holeSizePct) }),
  }
}

interface LoadedImage {
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif'
  base64: string
  width: number
  height: number
}

export async function loadImage(
  source: string,
  ctx: PathContext | undefined,
  index: number,
): Promise<LoadedImage> {
  const fail = (message: string): never => reject_(index, message)
  let bytes: Uint8Array
  if (/^https?:\/\//i.test(source)) {
    const resp = await fetchRemoteImage(source)
    if (!resp || !resp.ok) fail(`could not download ${source}`)
    bytes = await readBodyCapped(resp!, MAX_IMAGE_BYTES).catch((err: unknown) =>
      fail(
        err instanceof ResponseTooLargeError
          ? `image larger than 20 MB: ${source}`
          : `could not download ${source}`,
      ),
    )
  } else {
    // without a path context there are no roots to keep to: refused, never read
    if (!ctx) fail(`a local image needs a path context: ${source}`)
    const expanded = source.startsWith('~/') ? resolve(homedir(), source.slice(2)) : source
    const path = isAbsolute(expanded) ? expanded : resolve(ctx!.cwd, expanded)
    // the roots first: nothing outside them is probed
    assertAllowed(path, ctx!.env, 'read')
    if (!existsSync(path) || !statSync(path).isFile()) fail(`image not found: ${source}`)
    if (statSync(path).size > MAX_IMAGE_BYTES) fail(`image larger than 20 MB: ${source}`)
    bytes = new Uint8Array(readFileSync(path))
  }
  // without its camera data (docs/spec/office-hidden-data.md)
  bytes = await officePicture(stripPictureMetadata(bytes))
  const size = imageSize(bytes)
  if (
    !size ||
    (size.mime !== 'image/png' && size.mime !== 'image/jpeg' && size.mime !== 'image/gif')
  ) {
    fail(
      `${source} is not a PNG, JPEG or GIF image (WebP and AVIF need Chrome, Chromium or Edge to convert)`,
    )
  }
  return {
    mediaType: size!.mime as LoadedImage['mediaType'],
    base64: Buffer.from(bytes).toString('base64'),
    width: size!.width,
    height: size!.height,
  }
}

/** The app's frame: ~80 px per column, ~22 px per row, scaled to a picture at most 480 px wide. */
export function imageFrame({ width, height }: Pick<LoadedImage, 'width' | 'height'>): {
  rows: number
  columns: number
} {
  const scale = Math.min(1, 480 / Math.max(1, width))
  return {
    columns: Math.min(16, Math.max(2, Math.round((width * scale) / 80))),
    rows: Math.min(40, Math.max(2, Math.round((height * scale) / 22))),
  }
}

function reject_(index: number, message: string): never {
  throw new CliError(
    EXIT.usage,
    `ops[${index}] (addImage) rejected: ${message}`,
    { failures: [classifyOpError(index, 'addImage', message)] },
    { reason: 'op_rejected' },
  )
}

/** A validation cut to `left`: its formulas are written for its first cell, now another one. */
export function ruleFrom(
  rule: Record<string, unknown>,
  ranges: readonly RangeBounds[],
  left: readonly RangeBounds[],
): Record<string, unknown> {
  const [was, now] = [ownCell('validation', ranges), ownCell('validation', left)]
  const cut = { ...rule }
  for (const key of ['formula1', 'formula2']) {
    const text = rule[key]
    if (typeof text === 'string' && text.startsWith('='))
      cut[key] = offsetFormula(text, now.startRow - was.startRow, now.startColumn - was.startColumn)
  }
  return cut
}

type RuleDrafts = ReadonlyMap<string, { rules: { rule: object }[] }>

/** The rules the batch gave read the cells where a cut puts them. */
export function moveRules(
  drafts: readonly RuleDrafts[],
  source: string,
  cut: { from: RangeBounds; to: RangeBounds; toSheet: string },
): void {
  const move = moveOf({ kind: 'move-range', ...cut }, source)!
  for (const [home, { rules }] of drafts.flatMap((draft) => [...draft]))
    for (const each of rules) {
      const { subType } = each.rule as { subType?: string }
      const keys = subType === 'formula' ? ['value'] : ['formula1', 'formula2']
      each.rule = Object.fromEntries(
        Object.entries(each.rule).map(([key, text]) => [
          key,
          keys.includes(key) && typeof text === 'string' && text.startsWith('=')
            ? moveFormula(text, home, move)
            : text,
        ]),
      )
    }
}

type Link = SheetHyperlinkEdits['edits'][number]

/** The cells of `area` by the address each has after later sorts. */
function cellsBefore(area: RangeBounds, go: ReturnType<typeof cellAfter>) {
  const cells = new Map<string, { row: number; column: number }>()
  for (let row = area.startRow; row <= area.endRow; row++)
    for (let column = area.startColumn; column <= area.endColumn; column++) {
      const at = go(row, column)
      if (at) cells.set(formatAddress(at.row, at.column), { row, column })
    }
  return cells
}

export function carryAnnotations(
  op: Extract<SheetOperation, { op: 'moveRange' | 'copyRange' }>,
  name: (id: string) => string,
  file: (sheet: string) => SheetFileState,
  notes: Map<string, SheetNote[]>,
  edits: Map<string, Link[]>,
  reject: (message: string) => never,
  /** where the sorts after the op put a cell of a sheet; the links are read as they stand after them */
  after: (sheetId: string) => ReturnType<typeof cellAfter>,
) {
  const copy = op.op === 'copyRange'
  if (copy && (op.filterColumn !== undefined || (op.paste ?? 'all') !== 'all')) return
  const source = name(op.sourceSheetId ?? op.sheetId)
  const dest = name(op.sheetId)
  const from = parseRange(op.source)
  const to = copyTargetBounds({ ...op, op: copy ? 'copy_range' : 'move_range' })
  const sorted = after(op.sheetId)
  const move = moveOf({ kind: 'move-range', from, to, toSheet: dest }, source)!
  const sheets = [...new Set([source, dest])]
  const arrived: SheetNote[] = []
  const cleared: Link[] = []
  const pending: Link[] = []
  for (const sheet of sheets) {
    const state = file(sheet)
    const go = cellMover(sheet, move)
    const list = notes.get(sheet) ?? state.notes
    if (!copy && list.length) {
      const left = list.flatMap((note) => {
        const at = go(note.row, note.column)
        if (!at) return []
        if (at.sheet === sheet) return [{ ...note, row: at.row, column: at.column }]
        if (note.author.startsWith('tc='))
          reject(
            `${sheet}!${formatAddress(note.row, note.column)} has a threaded comment. Move it within this sheet or use Excel to move it across sheets.`,
          )
        arrived.push({ ...note, row: at.row, column: at.column })
        return []
      })
      if (left.length !== list.length || notes.has(sheet)) notes.set(sheet, left)
      else state.notes = left
    }

    const links = new Map(state.links)
    const changed = new Set<string>()
    for (const edit of edits.get(sheet) ?? []) {
      const ref = formatAddress(edit.row, edit.column)
      changed.add(ref)
      links.set(ref, edit.target)
    }
    const kept: Link[] = []
    const origins =
      copy && links.size
        ? cellsBefore(from, after(op.sourceSheetId ?? op.sheetId))
        : new Map<string, never>()
    if (!copy) state.links.clear()
    for (const [ref, value] of links) {
      const { row, column } = parseAddress(ref)
      const at = go(row, column)
      if (copy) {
        if (sheet === dest && holds(to, parseRange(ref)))
          cleared.push({ ...sorted(row, column)!, target: null })
        const own = sheet === source && origins.get(ref)
        if (own) {
          const offset = copySourceOffset(
            op,
            own.row - from.startRow,
            own.column - from.startColumn,
          )
          pending.push({
            ...sorted(to.startRow + offset.row, to.startColumn + offset.column)!,
            target: value,
          })
        }
      } else if (at) {
        const target = value?.startsWith('#') ? moveLocation(value, sheet, move) : value
        const link = { row: at.row, column: at.column, target }
        if (at.sheet !== sheet) pending.push(link)
        else if (changed.has(ref)) kept.push(link)
        else state.links.set(formatAddress(at.row, at.column), target)
      }
    }
    if (!copy && edits.has(sheet)) edits.set(sheet, kept)
  }
  if (arrived.length) notes.set(dest, [...(notes.get(dest) ?? file(dest).notes), ...arrived])
  if (cleared.length || pending.length)
    edits.set(dest, [...(edits.get(dest) ?? []), ...cleared, ...pending])
}
