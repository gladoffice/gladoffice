// SPDX-License-Identifier: Apache-2.0
/**
 * The grid stays light in both UI themes, like Excel's white sheet (docs/spec/shell.md,
 * UI consistency: the document canvas is always light). Univer's dark mode darkens its
 * own interface (formula bar, sheet tabs, menus) and, through the canvas colour service,
 * inverts every colour it paints on the grid: cells, gridlines, headers and the cell
 * editor. Painting each colour as it is keeps the grid as it looks in light mode while
 * the interface around it follows the theme.
 */
import { ICanvasColorService } from '@univerjs/engine-render'

import type { UniverRuntime } from './univer-state'

export function installLightCanvas(runtime: UniverRuntime): void {
  const colors = runtime.univer.__getInjector().get(ICanvasColorService)
  colors.getRenderColor = (color: string) => color
}
