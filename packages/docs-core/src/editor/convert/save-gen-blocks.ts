// SPDX-License-Identifier: Apache-2.0
// The save blocks of a generated chart or SmartArt diagram (save-plan.ts).
import type { ChartDisplay, DiagramDisplay, NewChart, SaveBlock } from '@gladoffice/docx-engine'
import { t } from '../../i18n/locale'
import { diagramOfAttrs, SMARTART_BOX } from '../smartart-attrs'

/** the outline and box a SmartArt block is drawn from at save time, or null */
export function sizedDiagram(attrs: Record<string, unknown>) {
  const diagram = diagramOfAttrs(attrs)
  if (!diagram) return null
  const display = attrs.diagramDisplay as DiagramDisplay | null
  return {
    diagram,
    extentPx: { w: display?.widthPx || SMARTART_BOX.w, h: display?.heightPx || SMARTART_BOX.h },
  }
}

export function newChartBlock(attrs: Record<string, unknown>): SaveBlock {
  // in-place edits live in chartDisplay; the saved part reflects them
  const spec = { ...(attrs.genChart as NewChart) }
  const display = attrs.chartDisplay as ChartDisplay | null
  if (display) {
    if (display.title !== undefined) spec.title = display.title
    spec.categories = display.categories
    spec.series = display.series.map((s, i) => ({
      name: s.name ?? spec.series[i]?.name ?? t('editorChartSeries', { num: i + 1 }),
      values: s.values,
      ...(s.color ? { color: s.color } : {}),
      ...(s.pointColors ? { pointColors: s.pointColors } : {}),
    }))
  }
  return {
    kind: 'chart',
    chart: spec,
    ...(display?.widthPx && display.heightPx
      ? { extentPx: { w: display.widthPx, h: display.heightPx } }
      : {}),
  }
}
