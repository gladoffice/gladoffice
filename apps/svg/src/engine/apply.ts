// SPDX-License-Identifier: Apache-2.0
import type { SceneNode, Transform } from '../model/types'
import type { Overrides } from './sample'

const TRANSFORM_PROPERTIES = ['x', 'y', 'rotation', 'scaleX', 'scaleY'] as const

export function nodeWithOverrides(node: SceneNode, overrides: Overrides | undefined): SceneNode {
  if (!overrides) return node

  let transform: Transform | undefined
  for (const property of TRANSFORM_PROPERTIES) {
    const value = overrides[property]
    if (typeof value !== 'number') continue
    transform ??= { ...node.transform }
    transform[property] = value
  }

  let fill = node.fill
  if (typeof overrides.fillColor === 'string' && node.fill.kind === 'solid') {
    fill = { ...node.fill, color: overrides.fillColor }
  }

  let stroke = node.stroke
  if (stroke) {
    const strokeWidth = overrides.strokeWidth
    const dashOffset = overrides.dashOffset
    const strokeColor = overrides.strokeColor
    if (
      typeof strokeWidth === 'number' ||
      typeof dashOffset === 'number' ||
      (typeof strokeColor === 'string' && stroke.paint.kind === 'solid')
    ) {
      stroke = {
        ...stroke,
        width: typeof strokeWidth === 'number' ? strokeWidth : stroke.width,
        dashOffset: typeof dashOffset === 'number' ? dashOffset : stroke.dashOffset,
        paint:
          typeof strokeColor === 'string' && stroke.paint.kind === 'solid'
            ? { ...stroke.paint, color: strokeColor }
            : stroke.paint,
      }
    }
  }

  const opacity = typeof overrides.opacity === 'number' ? overrides.opacity : node.opacity
  const pathD =
    node.type === 'path' && typeof overrides.pathD === 'string' ? overrides.pathD : undefined
  const changed =
    transform !== undefined ||
    fill !== node.fill ||
    stroke !== node.stroke ||
    opacity !== node.opacity ||
    pathD !== undefined
  if (!changed) return node

  return {
    ...node,
    transform: transform ?? node.transform,
    opacity,
    fill,
    stroke,
    ...(pathD === undefined ? {} : { d: pathD }),
  } as SceneNode
}
