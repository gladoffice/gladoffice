// SPDX-License-Identifier: Apache-2.0
/**
 * The grid stays light in both UI themes, like Excel's white sheet (docs/spec/shell.md,
 * UI consistency: the document canvas is always light). Univer's dark mode darkens its
 * own interface (formula bar, sheet tabs, menus) and, through the canvas colour service,
 * inverts every colour it paints on a canvas: cells, gridlines, headers and the cell editor
 * (the formula bar's field has its own colours, formula-bar-colors.ts). Painting each colour as it is keeps the grid as it looks in
 * light mode while the interface around it follows the theme; the empty cells, which the
 * canvas leaves transparent, show the white paper styles.css puts behind it.
 */
import { ICanvasColorService } from '@univerjs/engine-render'

import type { UniverRuntime } from './univer-state'

export function installLightCanvas(runtime: UniverRuntime): void {
  const colors = runtime.univer.__getInjector().get(ICanvasColorService)
  colors.getRenderColor = (color: string) => color
}
