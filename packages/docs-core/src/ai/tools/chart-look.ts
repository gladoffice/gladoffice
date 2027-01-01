// SPDX-License-Identifier: Apache-2.0
// The colours and the size insert_chart takes (docs/spec/agent-editors.md, Chart colours).
import type { NewChart } from '@gladoffice/docx-engine'
import { chartColorAt, chartColorValues, type ChartColors } from '@gladoffice/platform/chart-colors'
import type { AgentToolCall } from '../../shared/ipc'
import { LENGTH_DESC } from '../floating-ops'
import { emuToPx, parseEmu } from '../lengths'

/** What a chart without a size is saved at: 6 by 3.5 in. */
const DEFAULT_PX = { w: 576, h: 336 }

/** The series with their own colours, a pie's on its slices; or why the field is refused. */
export function colouredSeries(
  kind: NewChart['kind'],
  series: NewChart['series'],
  categories: number,
  colors: unknown,
): NewChart['series'] | { error: string } {
  if (colors === undefined) return series
  if (!chartColorValues(colors)?.every((c) => /^#?[0-9a-f]{6}$/i.test(String(c))))
    return { error: 'colors must be a list of "#RRGGBB", or {"<index>": "#RRGGBB"}' }
  const at = (i: number) =>
    chartColorAt(colors as ChartColors, i)
      ?.replace('#', '')
      .toUpperCase()
  if (kind === 'pie') {
    const pointColors = Array.from({ length: categories }, (_, i) => at(i) ?? null)
    return series.map((s) => ({ ...s, pointColors }))
  }
  return series.map((s, i) => {
    const color = at(i)
    return color ? { ...s, color } : s
  })
}

/** The chart's box; one side alone keeps the default's proportions. */
export function chartBox(
  input: AgentToolCall['input'],
): { widthPx?: number; heightPx?: number } | { error: string } {
  if (input.width === undefined && input.height === undefined) return {}
  const px = (v: unknown) => {
    const emu = v === undefined ? undefined : parseEmu(v, 'pt')
    return emu && emu > 0 ? emuToPx(emu) : undefined
  }
  const [w, h] = [px(input.width), px(input.height)]
  if ((input.width !== undefined && !w) || (input.height !== undefined && !h))
    return { error: `width and height must be ${LENGTH_DESC}` }
  return {
    widthPx: Math.round(w ?? (h! * DEFAULT_PX.w) / DEFAULT_PX.h),
    heightPx: Math.round(h ?? (w! * DEFAULT_PX.h) / DEFAULT_PX.w),
  }
}
