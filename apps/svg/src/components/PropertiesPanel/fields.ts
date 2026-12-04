// SPDX-License-Identifier: Apache-2.0
import type { AnimatableProperty, NodeId } from '../../model/types'
import { byNode, type NodePropsPatch, type NodePropsPatches } from '../../store/commands'

/** The property panel helpers shared by the generic sections and the Path section. */

let propertyEditSequence = 0

export function nextMergeKey(field: string): string {
  propertyEditSequence += 1
  return `property-${field}-${propertyEditSequence}`
}

/**
 * An edit of the selected layers, each patch computed from that layer's own values: a
 * field the edit does not change is never filled in from another layer (the first one
 * selected, say). A layer the edit leaves alone returns undefined.
 */
export function eachNode<N extends { id: NodeId }>(
  nodes: readonly N[],
  patch: (node: N) => NodePropsPatch | undefined,
): NodePropsPatches {
  const patches: Partial<Record<NodeId, NodePropsPatch>> = Object.create(null)
  for (const node of nodes) {
    const nodePatch = patch(node)
    if (nodePatch) patches[node.id] = nodePatch
  }
  return byNode(patches)
}

function rounded(value: number): number {
  return Number(value.toFixed(3))
}

/** The selected layers' common value, rounded, or '' when they differ. */
export function sharedValue(values: number[]): number | '' {
  if (values.length === 0) return ''
  return values.every((value) => Math.abs(value - values[0]!) < 0.0001) ? rounded(values[0]!) : ''
}

export interface KeyframeControl {
  active: boolean
  animated: boolean
  disabled?: boolean
  property: AnimatableProperty
  onSet(): void
}
