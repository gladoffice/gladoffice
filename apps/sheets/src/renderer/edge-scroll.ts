// SPDX-License-Identifier: Apache-2.0
import { ScrollTimer } from '@univerjs/engine-render'

/**
 * A drag near the grid's edge scrolls on. Univer begins 60 px before the right edge: the whole
 * last column in view, where a range could not be drawn without selecting columns beyond it, on
 * a phone a sixth of the grid. 15 px, as Univer has it at the bottom.
 */
export const EDGE = { t: 0, r: 15, b: 15, l: 0 }

export function installEdgeScroll(): void {
  ScrollTimer.create = (scene, type, padding = EDGE) => new ScrollTimer(scene, type, padding)
}
