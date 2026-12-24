// SPDX-License-Identifier: Apache-2.0
// Data labels through a change of a chart's type or stacking (docs/spec/editors/spreadsheet.md,
// Labels of a changed chart).

const PLOT = /<c:([a-zA-Z0-9]+Chart)>([\s\S]*?)<\/c:\1>/g
const SERIES = /<c:ser>[\s\S]*?<\/c:ser>/g
const PLOT_LABELS = /<\/c:ser>\s*(<c:dLbls>[\s\S]*?<\/c:dLbls>)/
// what the schema puts next after a series' labels; an extLst may be a point's, before them
const AFTER_LABELS = /<c:(?:trendline|errBars|cat|val)[\s>/]/

/** Where each type may put its labels; null for a type no edit makes. */
function places(plot: string, stacked: boolean): readonly string[] | null {
  if (plot === 'barChart') return ['ctr', 'inEnd', 'inBase', ...(stacked ? [] : ['outEnd'])]
  if (plot === 'lineChart') return ['t', 'b', 'l', 'r', 'ctr']
  if (plot === 'pieChart') return ['bestFit', 'ctr', 'inEnd', 'outEnd']
  return plot === 'areaChart' || plot === 'doughnutChart' ? [] : null
}

/** Labels keep a place their plot allows; without one they go where Excel puts them itself. */
export function fitLabelPlaces(chartXml: string): string {
  return chartXml.replace(PLOT, (plot: string, name: string) => {
    const allowed = places(name, /<c:grouping val="(?:stacked|percentStacked)"/.test(plot))
    return plot.replace(/<c:dLblPos val="([^"]*)"\s*\/>/g, (tag, place: string) =>
      !allowed || allowed.includes(place) ? tag : '',
    )
  })
}

/** The plots of a combo that become one: where their labels differ, each series takes its own
 *  plot's along, as one plot has room for one setting only. */
export function plotsWithOwnLabels(plots: readonly string[]): string {
  const labels = plots.map((plot) => PLOT_LABELS.exec(plot)?.[1] ?? '')
  if (labels.every((label) => label === labels[0])) return plots.join('')
  return plots
    .map((plot, index) =>
      plot
        .replace(PLOT_LABELS, () => '</c:ser>')
        .replace(SERIES, (series) => {
          if (series.includes('<c:dLbls>')) return series
          const at = AFTER_LABELS.exec(series)?.index ?? series.length - '</c:ser>'.length
          return series.slice(0, at) + (labels[index] ?? '') + series.slice(at)
        }),
    )
    .join('')
}
