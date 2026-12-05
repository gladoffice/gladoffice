// SPDX-License-Identifier: Apache-2.0
/**
 * A gallery shape in the markup (docs/spec/svg-editor.md, Basic shapes): a plain `<path>`
 * with its parameters in `data-gladoffice-shape*` attributes, read back as the shape when a
 * file has no model. Neither direction needs the gallery itself.
 */
import { compensateTransformForAnchor } from '../model/geometry'
import { MAX_SHAPE_SIZE } from '../model/factories'
import type { SceneNode, ShapeNode } from '../model/types'

const SHAPE = 'data-gladoffice-shape'
const SIZE = 'data-gladoffice-shape-size'
const ADJUST = 'data-gladoffice-shape-adjust'

const n = (value: number) => String(Math.round(value * 1000) / 1000)

/** The attributes that carry a shape's parameters. */
export function shapeMarkupAttributes(node: ShapeNode): Record<string, string> {
  // in key order, as the model's JSON writes them, so a clean save matches its markup
  const adjust = Object.entries(node.adjust ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return {
    [SHAPE]: node.shapeId,
    // never rounded to 0, which the reader refuses
    [SIZE]: `${n(Math.max(0.001, node.width))} ${n(Math.max(0.001, node.height))}`,
    ...(adjust.length
      ? { [ADJUST]: adjust.map(([key, value]) => `${key}=${n(value)}`).join(';') }
      : {}),
  }
}

const ID = /^[A-Za-z0-9:_-]{1,64}$/
const NUMBER = /^-?\d+(?:\.\d+)?$/

function readAdjust(value: string | undefined): Record<string, number> | null | undefined {
  if (value === undefined) return undefined
  const adjust: Record<string, number> = {}
  for (const pair of value.split(';')) {
    const [key, number, extra] = pair.split('=')
    if (
      extra !== undefined ||
      !key ||
      !/^[A-Za-z]\w*$/.test(key) ||
      !number ||
      !NUMBER.test(number)
    )
      return null
    const parsed = Number(number)
    if (!Number.isFinite(parsed)) return null
    adjust[key] = parsed
  }
  return adjust
}

/**
 * An imported path whose attributes name a shape with a size becomes that shape, its `d` as
 * written; any other path (or one with a broken attribute) stays as it is.
 */
export function shapeFromPath(node: SceneNode): SceneNode {
  if (node.type !== 'path') return node
  const attrs = node.attrs ?? {}
  const shapeId = attrs[SHAPE]
  if (!shapeId || !ID.test(shapeId)) return node
  const size = attrs[SIZE]?.trim().split(/\s+/)
  if (size?.length !== 2 || !size.every((part) => NUMBER.test(part))) return node
  const [width, height] = size.map(Number) as [number, number]
  const fits = (size: number) => size > 0 && size <= MAX_SHAPE_SIZE
  if (!fits(width) || !fits(height)) return node
  const adjust = readAdjust(attrs[ADJUST])
  if (adjust === null) return node
  const { [SHAPE]: _shape, [SIZE]: _size, [ADJUST]: _adjust, ...rest } = attrs
  const { attrs: _attrs, type: _type, ...base } = node
  return {
    ...base,
    ...(Object.keys(rest).length ? { attrs: rest } : {}),
    type: 'shape',
    shapeId,
    width,
    height,
    ...(adjust ? { adjust } : {}),
    // it turns about its centre, as a shape drawn here
    transform: compensateTransformForAnchor(node.transform, width / 2, height / 2),
  }
}
