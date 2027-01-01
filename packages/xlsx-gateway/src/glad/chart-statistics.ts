// SPDX-License-Identifier: Apache-2.0
// The error bars and trendlines of a chart's series: as the file has them, as an edit asks for
// them, and written into the chart part (docs/spec/sheets-agent.md, Chart axes;
// docs/spec/editors/spreadsheet.md, Error bars, Trendlines).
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

/// One `c:trendline`, its `kind` and `dash` in the file's words, its width in points.
export const shownTrendlineSchema = z
  .object({
    kind: z.string(),
    name: z.string().optional(),
    order: z.number().int().optional(),
    period: z.number().int().optional(),
    forward: z.number().finite().optional(),
    backward: z.number().finite().optional(),
    intercept: z.number().finite().optional(),
    rSquared: z.boolean(),
    equation: z.boolean(),
    color: z.string().optional(),
    width: z.number().finite().optional(),
    dash: z.string().optional(),
  })
  .strict()
export type ShownTrendline = z.infer<typeof shownTrendlineSchema>

/// What a series carries of them, in the opened file and in a chart that is added.
export const seriesStatisticsShape = {
  trendlines: z.array(shownTrendlineSchema).optional(),
  errorBars: z.array(shownErrorBarsSchema).optional(),
}
export interface SeriesStatistics {
  trendlines?: ShownTrendline[] | undefined
  errorBars?: ShownErrorBars[] | undefined
}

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
      value: z
        .number()
        .finite()
        .positive()
        .optional()
        .describe(
          'percent, standard deviations or an amount in the axis unit, over 0, default 5, 1, 1',
        ),
      direction: z.enum(['both', 'plus', 'minus']).optional(),
    })
    .strict(),
])
export type ErrorBarsEdit = z.infer<typeof errorBarsEditSchema>

const label = { showEquation: z.boolean().optional(), showRSquared: z.boolean().optional() }

export const trendlineEditSchema = z.union([
  z.enum(['none', 'linear']),
  z.object({ type: z.enum(['linear', 'exponential', 'logarithmic', 'power']), ...label }).strict(),
  z
    .object({
      type: z.literal('polynomial'),
      order: z.number().int().min(2).max(6).describe('degree of the polynomial, 2 to 6'),
      ...label,
    })
    .strict(),
  z
    .object({
      type: z.literal('movingAverage'),
      period: z.number().int().min(2).max(255).describe('number of points averaged, 2 to 255'),
    })
    .strict(),
])
export type TrendlineEdit = z.infer<typeof trendlineEditSchema>

const seriesIndex = z.string().regex(/^[0-9]{1,3}$/)
/// An edit's, by series index; "none" removes them (bar, column, line, scatter).
export const statisticsEditShape = {
  trendlines: z.record(seriesIndex, trendlineEditSchema).optional(),
  errorBars: z.record(seriesIndex, errorBarsEditSchema).optional(),
}
export interface StatisticsEdit {
  trendlines?: Record<string, TrendlineEdit> | undefined
  errorBars?: Record<string, ErrorBarsEdit> | undefined
}

const TREND_KINDS = {
  linear: 'linear',
  exponential: 'exp',
  logarithmic: 'log',
  power: 'power',
  polynomial: 'poly',
  movingAverage: 'movingAvg',
}

/// The bars an edit asks for, along the value axis, with Excel's own amount where it names none.
function errorBarsOf(edit: ErrorBarsEdit): ShownErrorBars[] {
  if (edit === 'none') return []
  const usual = ERROR_KINDS[edit.type]
  const value = 'value' in usual ? { value: edit.value ?? usual.value } : {}
  return [{ axis: 'y', side: edit.direction ?? 'both', kind: usual.kind, ...value, endCap: true }]
}

interface TrendlineWish {
  type: keyof typeof TREND_KINDS
  order?: number | undefined
  period?: number | undefined
  showEquation?: boolean | undefined
  showRSquared?: boolean | undefined
}

function trendlinesOf(edit: TrendlineEdit): ShownTrendline[] {
  if (edit === 'none') return []
  const { type, order, period, showEquation, showRSquared }: TrendlineWish =
    edit === 'linear' ? { type: edit } : edit
  return [
    {
      kind: TREND_KINDS[type],
      ...(order === undefined ? {} : { order }),
      ...(period === undefined ? {} : { period }),
      rSquared: showRSquared === true,
      equation: showEquation === true,
    },
  ]
}

/// Whether an edit makes a chart a kind that holds neither.
export const dropsStatistics = (edit: { chartType?: string | undefined }): boolean =>
  ['area', 'pie', 'doughnut'].includes(edit.chartType ?? '')

/// What an edit makes of a series' statistics on screen: a type without them drops them.
export function seriesStatistics(
  edit: StatisticsEdit & { chartType?: string | undefined },
  index: string,
): SeriesStatistics {
  if (dropsStatistics(edit)) return { trendlines: undefined, errorBars: undefined }
  const [lines, bars] = [edit.trendlines?.[index], edit.errorBars?.[index]]
  return {
    ...(lines === undefined ? {} : { trendlines: trendlinesOf(lines) }),
    ...(bars === undefined ? {} : { errorBars: errorBarsOf(bars) }),
  }
}

const PLOTS = ['barChart', 'lineChart', 'scatterChart', 'bubbleChart', 'stockChart']

/// Why a chart of these types cannot take the error bars or trendlines an edit asks for.
export function statisticsProblem(
  chartTypes: readonly string[],
  series: number,
  edit: { trendlines?: object | undefined; errorBars?: object | undefined },
): string | null {
  const wanted = [edit.trendlines, edit.errorBars].flatMap((asked) => Object.keys(asked ?? {}))
  if (wanted.length === 0) return null
  if (!chartTypes.some((type) => PLOTS.includes(type)))
    return 'Only column, bar, line and scatter charts take error bars and trendlines.'
  const missing = wanted.find((index) => Number(index) >= series)
  return missing === undefined ? null : `The chart has no series ${missing}.`
}

const value = (name: string, val: string | number | undefined) =>
  val === undefined ? '' : `<c:${name} val="${val}"/>`

function lineXml(line: Partial<Pick<ShownTrendline, 'color' | 'width' | 'dash'>>): string {
  const fill = line.color?.startsWith('#')
    ? `<a:solidFill><a:srgbClr val="${line.color.slice(1)}"/></a:solidFill>`
    : ''
  const dash = line.dash ? `<a:prstDash val="${escapeMarkup(line.dash)}"/>` : ''
  const width = line.width === undefined ? '' : ` w="${Math.round(line.width * 12700)}"`
  return fill || dash || width ? `<c:spPr><a:ln${width}>${fill}${dash}</a:ln></c:spPr>` : ''
}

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
  return (
    `<c:errBars>${plot === 'barChart' ? '' : value('errDir', bars.axis)}` +
    `${value('errBarType', bars.side)}${value('errValType', bars.kind)}` +
    `${value('noEndCap', bars.endCap ? 0 : 1)}${given('plus')}${given('minus')}` +
    `${value('val', bars.value)}${lineXml({ color: bars.color })}</c:errBars>`
  )
}

const trendlineXml = (line: ShownTrendline): string =>
  `<c:trendline>${line.name === undefined ? '' : `<c:name>${escapeMarkup(line.name)}</c:name>`}` +
  `${lineXml(line)}${value('trendlineType', line.kind)}` +
  `${value('order', line.order)}${value('period', line.period)}${value('forward', line.forward)}` +
  `${value('backward', line.backward)}${value('intercept', line.intercept)}` +
  `${value('dispRSqr', line.rSquared ? 1 : 0)}${value('dispEq', line.equation ? 1 : 0)}</c:trendline>`

/// The chart part with these on a series, in place of those of the kind it had. Trendlines come
/// before error bars, both before the data; an `extLst` may stand earlier, in the labels.
function setStatistics(
  xml: string,
  index: number,
  { trendlines, errorBars }: SeriesStatistics,
): string {
  const series = orderedSeries(xml)[index]
  if (!series) throw new Error(`Chart has no series ${index}.`)
  const plot = [...xml.slice(0, series.start).matchAll(/<c:(\w+Chart)>/g)].at(-1)![1]!
  const put = (ser: string, tag: string, before: RegExp, added: string[] | undefined) => {
    if (!added) return ser
    if (added.length && !PLOTS.includes(plot))
      throw new Error(
        `A ${plot} series cannot have ${tag === 'errBars' ? 'error bars' : 'a trendline'}.`,
      )
    const bare = ser.replace(new RegExp(`<c:${tag}>[\\s\\S]*?</c:${tag}>`, 'g'), '')
    const at = before.exec(bare)!.index
    return bare.slice(0, at) + added.join('') + bare.slice(at)
  }
  const barred = put(
    series.xml,
    'errBars',
    /<c:(?:cat|val|xVal|yVal)[\s>]|<\/c:ser>/,
    errorBars?.map((bars) => errorBarsXml(bars, plot)),
  )
  const done = put(
    barred,
    'trendline',
    /<c:(?:errBars|cat|val|xVal|yVal)[\s>]|<\/c:ser>/,
    trendlines?.map(trendlineXml),
  )
  return xml.slice(0, series.start) + done + xml.slice(series.start + series.xml.length)
}

/// A type of chart that takes none of these is refused here, also when the same edit sets it.
export const editStatistics = (xml: string, { trendlines, errorBars }: StatisticsEdit): string =>
  [...new Set([trendlines, errorBars].flatMap((asked) => Object.keys(asked ?? {})))]
    .map((index) => [Number(index), seriesStatistics({ trendlines, errorBars }, index)] as const)
    .reduce((out, [index, statistics]) => setStatistics(out, index, statistics), xml)

/// A new chart's part with what its series have of these.
export const withStatistics = (xml: string, series: readonly SeriesStatistics[]): string =>
  series.reduce(
    (out, held, index) =>
      held.trendlines?.length || held.errorBars?.length ? setStatistics(out, index, held) : out,
    xml,
  )
