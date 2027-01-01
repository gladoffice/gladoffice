// SPDX-License-Identifier: Apache-2.0
// The error bars of a chart's series: as the file has them, as an edit asks for them, and written
// into the chart part (docs/spec/sheets-agent.md, Chart axes; docs/spec/editors/spreadsheet.md,
// Error bars).
import { escapeMarkup } from '@gladoffice/platform/escape'
import { z } from 'zod'
import { orderedSeries } from './chart-values'

const amounts = z.array(z.number().finite()).optional()

/// One `c:errBars`, its `kind` in the file's words; `plus` and `minus` hold the amounts of `cust`.
export const shownErrorBarsSchema = z
  .object({
    axis: z.string(),
    side: z.string(),
    kind: z.string(),
    value: z.number().finite().optional(),
    plus: amounts,
    plusRef: z.string().optional(),
    minus: amounts,
    minusRef: z.string().optional(),
    endCap: z.boolean(),
    color: z.string().optional(),
  })
  .strict()
export type ShownErrorBars = z.infer<typeof shownErrorBarsSchema>

const ERROR_KINDS = {
  standardError: { kind: 'stdErr' },
  standardDeviation: { kind: 'stdDev', value: 1 },
  percentage: { kind: 'percentage', value: 5 },
  fixedValue: { kind: 'fixedVal', value: 1 },
}

/// `value` is the amount, the percent or the number of deviations; a standard error has none.
export const errorBarsEditSchema = z.union([
  z.literal('none'),
  z
    .object({
      type: z.enum(['standardError', 'standardDeviation', 'percentage', 'fixedValue']),
      value: z.number().finite().positive().optional(),
      direction: z.enum(['both', 'plus', 'minus']).optional(),
    })
    .strict(),
])
export type ErrorBarsEdit = z.infer<typeof errorBarsEditSchema>

/// The bars an edit asks for, along the value axis, with Excel's own amount where it names none.
export function errorBarsOf(edit: ErrorBarsEdit): ShownErrorBars[] {
  if (edit === 'none') return []
  const usual = ERROR_KINDS[edit.type]
  const value = 'value' in usual ? { value: edit.value ?? usual.value } : {}
  return [{ axis: 'y', side: edit.direction ?? 'both', kind: usual.kind, ...value, endCap: true }]
}

/// What an edit makes of a series' statistics on screen: a type without them drops them.
export function seriesStatistics(
  edit: {
    chartType?: string | undefined
    errorBars?: Record<string, ErrorBarsEdit> | undefined
  },
  index: string,
): { errorBars?: ShownErrorBars[] | undefined } {
  if (['area', 'pie', 'doughnut'].includes(edit.chartType ?? '')) return { errorBars: undefined }
  const bars = edit.errorBars?.[index]
  return bars === undefined ? {} : { errorBars: errorBarsOf(bars) }
}

const PLOTS = ['barChart', 'lineChart', 'scatterChart', 'bubbleChart', 'stockChart']

/// Why a chart of these types cannot take the error bars an edit asks for.
export function statisticsProblem(
  chartTypes: readonly string[],
  series: number,
  edit: { errorBars?: Record<string, unknown> | undefined },
): string | null {
  const wanted = Object.keys(edit.errorBars ?? {})
  if (wanted.length === 0) return null
  if (!chartTypes.some((type) => PLOTS.includes(type)))
    return 'Only column, bar, line and scatter charts take error bars.'
  const missing = wanted.find((index) => Number(index) >= series)
  return missing === undefined ? null : `The chart has no series ${missing}.`
}

const DATA = /<c:(?:cat|val|xVal|yVal)[\s>]|<\/c:ser>/

function errorBarsXml(bars: ShownErrorBars, plot: string): string {
  const given = (name: 'plus' | 'minus') => {
    const list = bars[name]
    const ref = bars[`${name}Ref`]
    if (!list && !ref) return ''
    const points = (list ?? []).map((v, idx) => `<c:pt idx="${idx}"><c:v>${v}</c:v></c:pt>`)
    const cache = `<c:formatCode>General</c:formatCode><c:ptCount val="${points.length}"/>${points.join('')}`
    const held = ref
      ? `<c:numRef><c:f>${escapeMarkup(ref)}</c:f><c:numCache>${cache}</c:numCache></c:numRef>`
      : `<c:numLit>${cache}</c:numLit>`
    return `<c:${name}>${held}</c:${name}>`
  }
  const line = bars.color?.startsWith('#')
    ? `<c:spPr><a:ln><a:solidFill><a:srgbClr val="${bars.color.slice(1)}"/></a:solidFill></a:ln></c:spPr>`
    : ''
  return (
    `<c:errBars>${plot === 'barChart' ? '' : `<c:errDir val="${bars.axis}"/>`}` +
    `<c:errBarType val="${bars.side}"/><c:errValType val="${bars.kind}"/>` +
    `<c:noEndCap val="${bars.endCap ? 0 : 1}"/>${given('plus')}${given('minus')}` +
    `${bars.value === undefined ? '' : `<c:val val="${bars.value}"/>`}${line}</c:errBars>`
  )
}

/// The chart part with these error bars on a series, in place of those it had.
export function setErrorBars(xml: string, index: number, bars: readonly ShownErrorBars[]): string {
  const series = orderedSeries(xml)[index]
  if (!series) throw new Error(`Chart has no series ${index}.`)
  const plot = [...xml.slice(0, series.start).matchAll(/<c:(\w+Chart)>/g)].at(-1)![1]!
  if (bars.length && !PLOTS.includes(plot))
    throw new Error(`A ${plot} series cannot have error bars.`)
  const bare = series.xml.replace(/<c:errBars>[\s\S]*?<\/c:errBars>/g, '')
  const at = DATA.exec(bare)!.index
  const added = bars.map((one) => errorBarsXml(one, plot)).join('')
  const end = series.start + series.xml.length
  return xml.slice(0, series.start) + bare.slice(0, at) + added + bare.slice(at) + xml.slice(end)
}

/// A new chart's part with what its series have of these.
export const withStatistics = (
  xml: string,
  series: readonly { readonly errorBars?: readonly ShownErrorBars[] | undefined }[],
): string =>
  series.reduce(
    (out, { errorBars }, index) => (errorBars?.length ? setErrorBars(out, index, errorBars) : out),
    xml,
  )
