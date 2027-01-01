// SPDX-License-Identifier: Apache-2.0
// Error bars of a chart's series, as Excel draws them (docs/spec/editors/spreadsheet.md, Error bars)
import type { ShownErrorBars } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import type { ChartSeries } from './chart-visual'

interface Ends {
  readonly low: number
  readonly high: number
}

/** Where the bar of each point begins and ends; null where the point has none. */
export function errorEnds(
  bars: ShownErrorBars,
  values: readonly number[],
  blanks: readonly number[] = [],
): (Ends | null)[] {
  const shown = values.filter((_, index) => !blanks.includes(index))
  const mean = shown.reduce((sum, value) => sum + value, 0) / (shown.length || 1)
  const deviation = Math.sqrt(
    shown.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, shown.length - 1),
  )
  // one amount is every point's
  const given = (list: readonly number[] = [], index: number): number =>
    (list.length === 1 ? list[0] : list[index]) ?? 0
  const { kind, value: amount = 0 } = bars
  return values.map((value, index) => {
    if (blanks.includes(index)) return null
    const centre = kind === 'stdDev' ? mean : value
    const even =
      kind === 'stdErr'
        ? deviation / Math.sqrt(shown.length)
        : kind === 'stdDev'
          ? deviation * amount
          : kind === 'percentage'
            ? Math.abs(value * amount) / 100
            : amount
    const plus = bars.side === 'minus' ? 0 : kind === 'cust' ? given(bars.plus, index) : even
    const minus = bars.side === 'plus' ? 0 : kind === 'cust' ? given(bars.minus, index) : even
    return plus === 0 && minus === 0 ? null : { low: centre - minus, high: centre + plus }
  })
}

/** The bars with the amounts of the cells they name; what cannot be read stays as the file had it. */
export const errorBarsFromCells = (
  list: readonly ShownErrorBars[],
  read: (ref: string | undefined) => Promise<{ vector: readonly unknown[] } | null> | null,
): Promise<ShownErrorBars[]> =>
  Promise.all(
    list.map(async (bars) => {
      const amounts = async (ref: string | undefined) =>
        (await read(ref))?.vector.map((value) => Number(value) || 0)
      const [plus, minus] = [await amounts(bars.plusRef), await amounts(bars.minusRef)]
      return { ...bars, plus: plus ?? bars.plus, minus: minus ?? bars.minus }
    }),
  )

/** The values an axis has to show for the error bars of these series. */
export const errorValues = (seriesList: readonly ChartSeries[]): number[] =>
  seriesList.flatMap((series) =>
    (series.errorBars ?? [])
      .filter((bars) => bars.axis !== 'x')
      .flatMap((bars) => errorEnds(bars, series.values, series.blanks))
      .flatMap((ends) => (ends ? [ends.low, ends.high] : [])),
  )

export function ErrorBars({
  series,
  count = series.values.length,
  xValues,
  across,
  along,
  xAlong,
  horizontal = false,
}: {
  readonly series: ChartSeries
  readonly count?: number
  /** the horizontal values of a scatter chart, for its bars along x */
  readonly xValues?: readonly number[]
  /** the place of a point on the axis its bars do not run along */
  readonly across: (index: number) => number
  /** the place of a value on the value axis */
  readonly along: (value: number) => number
  readonly xAlong?: (value: number) => number
  readonly horizontal?: boolean
}): React.JSX.Element | null {
  if (!series.errorBars?.length) return null
  return (
    <>
      {series.errorBars.map((bars, which) => {
        const onX = bars.axis === 'x' && xValues !== undefined && xAlong !== undefined
        const ends = errorEnds(bars, onX ? xValues : series.values, series.blanks)
        const place = onX ? xAlong : along
        const sideways = onX || horizontal
        return (
          <g key={which} stroke={bars.color ?? '#000000'} strokeWidth="1" pointerEvents="none">
            {ends.slice(0, count).map((end, index) => {
              if (!end) return null
              const at = onX ? along(series.values[index] ?? 0) : across(index)
              const [from, to] = [place(end.low), place(end.high)]
              const line = (a: number, b: number, c: number, d: number, name?: string) =>
                sideways ? (
                  <line className={name} x1={a} x2={b} y1={c} y2={d} />
                ) : (
                  <line className={name} x1={c} x2={d} y1={a} y2={b} />
                )
              return (
                <g key={index}>
                  {line(from, to, at, at, 'chart-error-bar')}
                  {bars.endCap && bars.side !== 'plus' && line(from, from, at - 3, at + 3)}
                  {bars.endCap && bars.side !== 'minus' && line(to, to, at - 3, at + 3)}
                </g>
              )
            })}
          </g>
        )
      })}
    </>
  )
}
