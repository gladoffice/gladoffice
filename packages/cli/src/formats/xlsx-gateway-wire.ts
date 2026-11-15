// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { ResponseTooLargeError, fetchRemoteImage, readBodyCapped } from '../remote-image'
import { columnLabel, type RangeBounds } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { ChartVisualState } from '@gladoffice/xlsx-gateway/domain/chart-visual'
import {
  matchableCellText,
  type WorkbookOperation,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type {
  WorkbookSnapshot,
  WorksheetState,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { CfWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import type { ChartAdd, DrawingAnchor } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type { DvWireRule } from '@gladoffice/xlsx-gateway/gateway/xlsx-dv'
import type { SheetStructuralOps } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { assertAllowed, type PathContext } from '../fs'
import { classifyOpError } from '../op-errors'
import { CliError, EXIT } from '../result'
import { imageSize } from './image-size'
import { officePicture } from './picture-convert'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

export type FilterDraft = { range: RangeBounds; columns: Map<number, string[]>; cleared: boolean }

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
      const a = was[address]
      const b = sheet.cells[address]
      if ((a?.value ?? null) !== (b?.value ?? null) || a?.formula !== b?.formula)
        out.push(`${name(sheet.id)}!${address}`)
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

export function sameArea(a: RangeBounds, b: RangeBounds): boolean {
  return (
    a.startRow === b.startRow &&
    a.endRow === b.endRow &&
    a.startColumn === b.startColumn &&
    a.endColumn === b.endColumn
  )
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
export function filteredRows(draft: FilterDraft, sheet: WorksheetState | undefined): number[] {
  const out = new Set<number>()
  for (const [colId, values] of draft.columns) {
    const wanted = new Set(values.map((v) => matchableCellText(v)))
    const column = draft.range.startColumn + colId
    for (let r = draft.range.startRow + 1; r <= draft.range.endRow; r++) {
      const cell = sheet?.cells[`${columnLabel(column)}${r + 1}`]
      const text = matchableCellText((cell?.value ?? null) as string | number | boolean | null)
      if (!wanted.has(text)) out.add(r)
    }
  }
  return [...out].sort((a, b) => a - b)
}

type CfRule = Extract<WorkbookOperation, { op: 'add_conditional_format' }>['rule']

/** DSL rule → the Univer rule model the gateway serializes (what the editor would have built). */
export function cfWireRule(rule: CfRule, bounds: RangeBounds): CfWireRule {
  const base = { ranges: [bounds], stopIfTrue: false }
  if (rule.kind === 'colorScale') {
    const stops = [
      rule.minColor,
      ...(rule.midColor === undefined ? [] : [rule.midColor]),
      rule.maxColor,
    ]
    return {
      ...base,
      rule: {
        type: 'colorScale',
        config: stops.map((color, index) => ({
          index,
          color,
          value:
            index === 0
              ? { type: 'min' }
              : index === stops.length - 1
                ? { type: 'max' }
                : { type: 'percentile', value: 50 },
        })),
      },
    }
  }
  if (rule.kind === 'dataBar') {
    return {
      ...base,
      rule: {
        type: 'dataBar',
        config: {
          min: { type: 'min' },
          max: { type: 'max' },
          positiveColor: rule.color ?? '#638EC6',
          nativeColor: '#FF555A',
        },
        isShowValue: true,
      },
    }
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

type DvRule = NonNullable<Extract<WorkbookOperation, { op: 'set_data_validation' }>['validation']>

export function dvWireRule(rule: DvRule): DvWireRule['rule'] {
  const common = { allowBlank: true, showErrorMessage: true }
  switch (rule.kind) {
    case 'list':
      return { ...common, type: 'list', formula1: rule.values.join(','), showDropDown: true }
    case 'listRef':
      return { ...common, type: 'list', formula1: `=${rule.range}`, showDropDown: true }
    case 'numberBetween':
      return {
        ...common,
        type: 'decimal',
        operator: 'between',
        formula1: String(rule.min),
        formula2: String(rule.max),
      }
    case 'dateBetween':
      return {
        ...common,
        type: 'date',
        operator: 'between',
        formula1: rule.start,
        formula2: rule.end,
      }
    case 'checkbox':
      return { ...common, type: 'checkbox' }
    case 'formula':
      return { ...common, type: 'custom', formula1: rule.formula }
  }
}

/** The chart the in-memory workbook built for add_chart → the gateway's chart part input (the app's toSaveVisualAdds). */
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
      err instanceof ResponseTooLargeError
        ? fail(`image larger than 20 MB: ${source}`)
        : Promise.reject(err),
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
  bytes = await officePicture(bytes)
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

function reject_(index: number, message: string): never {
  throw new CliError(
    EXIT.usage,
    `ops[${index}] (add_image) rejected: ${message}`,
    { failures: [classifyOpError(index, 'add_image', message)] },
    { reason: 'op_rejected' },
  )
}
