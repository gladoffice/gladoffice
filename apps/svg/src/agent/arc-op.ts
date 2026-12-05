// SPDX-License-Identifier: Apache-2.0
import { OpError } from '@gladoffice/platform/op-catalog'
import { arcFields, isPartialEllipse } from '../model/arc'
import type { ArcType, EllipseNode } from '../model/types'

const angle = (value: unknown) => (typeof value === 'number' ? value : undefined)

/**
 * The arc fields an `addEllipse` or `update` op gives (docs/spec/svg-editor.md, Shape
 * handles): `addEllipse` (no `node`) takes both angles or neither; `update` may change one, a
 * whole ellipse counting as 0 to 360. Equal angles give the whole ellipse (fields undefined).
 */
export function arcOf(op: Record<string, unknown>, node?: EllipseNode): Partial<EllipseNode> {
  const start = angle(op.startAngle)
  const end = angle(op.endAngle)
  const type = op.arcType as ArcType | undefined
  if (start === undefined && end === undefined && type === undefined) return {}
  if (!node && (start === undefined || end === undefined))
    throw new OpError('give startAngle and endAngle together (equal angles: the whole ellipse)')
  const arc = node && isPartialEllipse(node) ? node : undefined
  if (!arc && start === undefined && end === undefined)
    throw new OpError('arcType needs an arc: give startAngle and endAngle too')
  return arcFields(
    start ?? arc?.startAngle ?? 0,
    end ?? arc?.endAngle ?? 0,
    type ?? arc?.arcType ?? 'slice',
  )
}
