// SPDX-License-Identifier: Apache-2.0
/**
 * The chart style fields addChart and setChart share, with design_apply's names
 * (docs/spec/agent-editors.md, Slides charts and tables for outside agents): `legend`,
 * `dataLabels`, `fontSize` (pt), `color` and `fontFamily` of the chart text, validated
 * here and mapped to the engine's options.
 */
import type { NewChartOptions } from '@gladoffice/pptx-engine'
import { GuidedError, requireHexColor, type Op } from '../ops/registry'

const LEGEND = { none: 'none', bottom: 'b', top: 't', right: 'r', left: 'l' } as const

/** Chart text size range (pt). */
const CHART_FONT_PT = [6, 72] as const

type ChartTextOptions = Pick<
  NewChartOptions,
  | 'legendPos'
  | 'dataLabels'
  | 'dataLabelFmt'
  | 'valAxisFmt'
  | 'defaultTextPt'
  | 'defaultTextColor'
  | 'fontFamily'
>

/** The chart text fields of an op (or a setChart patch) as engine options. */
export function chartTextFields(src: Record<string, unknown>, opName: string): ChartTextOptions {
  const out: ChartTextOptions = {}
  if (src.legend !== undefined) {
    const pos = LEGEND[src.legend as keyof typeof LEGEND]
    if (typeof src.legend !== 'string' || !pos) {
      throw new GuidedError(
        `op "${opName}": "legend" must be one of ${Object.keys(LEGEND).join(', ')}, got ${JSON.stringify(src.legend)}.`,
      )
    }
    out.legendPos = pos
  }
  if (src.dataLabels !== undefined) {
    if (typeof src.dataLabels !== 'boolean') {
      throw new GuidedError(`op "${opName}": "dataLabels" must be true or false.`)
    }
    out.dataLabels = src.dataLabels
  }
  for (const key of ['dataLabelFmt', 'valAxisFmt'] as const) {
    const code = src[key]
    if (code === undefined) continue
    if (typeof code !== 'string')
      throw new GuidedError(`op "${opName}": "${key}" must be a number format string such as "0%".`)
    out[key] = code
  }
  if (src.fontSize !== undefined) {
    const pt = src.fontSize
    if (typeof pt !== 'number' || !(pt >= CHART_FONT_PT[0] && pt <= CHART_FONT_PT[1])) {
      throw new GuidedError(
        `op "${opName}": "fontSize" is the chart text size in pt, a number from ${CHART_FONT_PT[0]} to ${CHART_FONT_PT[1]}, got ${JSON.stringify(pt)}.`,
      )
    }
    out.defaultTextPt = pt
  }
  if (src.color !== undefined) {
    requireHexColor(src.color, opName, 'color')
    out.defaultTextColor = `#${String(src.color).replace('#', '').slice(0, 6)}`
  }
  if (src.fontFamily !== undefined) {
    if (typeof src.fontFamily !== 'string' || !src.fontFamily.trim()) {
      throw new GuidedError(`op "${opName}": "fontFamily" must be a typeface name.`)
    }
    out.fontFamily = src.fontFamily.trim()
  }
  return out
}

/** The setChart patch fields (the table guide documents each). */
const PATCH_FIELDS = new Set([
  'kind',
  'barDir',
  'categories',
  'series',
  'title',
  'colorScheme',
  'legend',
  'dataLabels',
  'dataLabelFmt',
  'valAxisFmt',
  'fontSize',
  'color',
  'fontFamily',
  'gridlines',
  'catAxisTitle',
  'valAxisTitle',
  'gapWidthPct',
  'holeSizePct',
  'switchRowCol',
  'pointColors',
  'seriesColors',
  'seriesShapes',
  'overlapPct',
  'minorGridlines',
  'catGridlines',
  'dataTable',
])

/** A setChart patch checked field by field and mapped to the engine's chart edit. */
export function chartPatch(op: Op): Record<string, unknown> {
  const patch = op.patch
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw new GuidedError(
      'op "setChart" needs "patch": an object of the chart fields to change, e.g. {"series":[{"name":"Revenue","values":[1,2,3]}]}.',
    )
  }
  const src = patch as Record<string, unknown>
  const unknown = Object.keys(src).filter((k) => !PATCH_FIELDS.has(k))
  if (unknown.length) {
    throw new GuidedError(
      `op "setChart": patch field(s) ${unknown.map((k) => `"${k}"`).join(', ')} unknown; the patch takes ${[...PATCH_FIELDS].join(', ')}.`,
    )
  }
  const { legend: _l, dataLabels: _d, fontSize: _f, color: _c, fontFamily: _ff, ...rest } = src
  if (Array.isArray(rest.series)) {
    const cats = Array.isArray(rest.categories) ? rest.categories.length : undefined
    for (const s of rest.series as Array<{ name?: unknown; values?: unknown }>) {
      if (
        !s ||
        !Array.isArray(s.values) ||
        s.values.some((v) => v !== null && typeof v !== 'number')
      ) {
        throw new GuidedError(
          'op "setChart": "series" is an array of {name, values:(number | null)[]}.',
        )
      }
      if (cats !== undefined && s.values.length !== cats) {
        throw new GuidedError(
          `op "setChart": series "${String(s.name)}" has ${s.values.length} values for ${cats} categories.`,
        )
      }
    }
  }
  return { ...rest, ...chartTextFields(src, 'setChart') }
}
