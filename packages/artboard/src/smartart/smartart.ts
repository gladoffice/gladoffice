// SPDX-License-Identifier: Apache-2.0
// Insert › SmartArt (docs/spec/smartart.md): a diagram group in one of the ten layouts.
import { sampleDiagram, type Diagram, type DiagramLayout } from '@gladoffice/diagram-core'
import type { GroupElement } from '../types'
import { diagramGroup } from './element'
import type { GraphLook } from './graph'

export { SMARTART_LAYOUTS } from './element'
export type SmartArtLayout = DiagramLayout

/**
 * A diagram group in a `width` × `height` box at 0, 0 (the caller places it): `diagram`,
 * in its own layout, or the layout's sample outline with `label` in every node.
 */
export function smartArt(
  layout: SmartArtLayout,
  width: number,
  height: number,
  label: string,
  diagram: Diagram = sampleDiagram(layout, label),
  look?: GraphLook,
): GroupElement {
  return diagramGroup(diagram, width, height, look)
}
