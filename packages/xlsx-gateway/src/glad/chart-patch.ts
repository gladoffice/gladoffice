// SPDX-License-Identifier: Apache-2.0
// Chart-part writers that live outside this engine (the major unit and secondary axes of
// @gladoffice/sheets-core/chart-axes). The editor and the CLI install one before they save; it
// runs after the edits of src/gateway/xlsx-chart.ts.
import { ChartEditError } from '../gateway/xlsx-chart'
import type { WorkbookChartEdit } from '../shared/edit-schemas'
import { editStatistics } from './chart-statistics'
import { orderedSeries } from './chart-values'

export function editSeries(xml: string, index: number, edit: (series: string) => string) {
  const series = orderedSeries(xml)[index]
  if (!series) throw new ChartEditError(`Chart has no series with index ${index}.`)
  return xml.slice(0, series.start) + edit(series.xml) + xml.slice(series.start + series.xml.length)
}

type ChartPartPatch = (chartXml: string, edit: WorkbookChartEdit) => string
let chartPartPatch: ChartPartPatch | null = null
export function setChartPartPatch(patch: ChartPartPatch | null): void {
  chartPartPatch = patch
}

export function patchChartPart(xml: string, edit: WorkbookChartEdit): string {
  const ours = edit.valueAxis?.majorUnit !== undefined || edit.seriesAxis !== undefined
  if (ours && !chartPartPatch)
    throw new ChartEditError('Axis units and secondary axes need the GladOffice chart writers.')
  try {
    return editStatistics(ours ? chartPartPatch!(xml, edit) : xml, edit)
  } catch (error) {
    throw new ChartEditError(error instanceof Error ? error.message : String(error))
  }
}

export function movedLegend(xml: string, position: string) {
  const legend = /<c:legend>[\s\S]*?<\/c:legend>/.exec(xml)?.[0]
  // A manual layout overrides the requested side.
  return (legend ?? '<c:legend><c:overlay val="0"/></c:legend>')
    .replace(/<c:layout>\s*<c:manualLayout>[\s\S]*?<\/c:manualLayout>\s*<\/c:layout>/, '')
    .replace(
      /<c:legend>(?:\s*<c:legendPos\b[^>]*\/>)?/,
      () => `<c:legend><c:legendPos val="${position}"/>`,
    )
}
