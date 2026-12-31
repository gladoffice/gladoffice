// SPDX-License-Identifier: Apache-2.0
/**
 * The fixed camera's scene at a driver value (docs/spec/fly-through.md, 13.2 and 13.3), pure:
 * each object's state at a stop (its key, or between the nearest keys), tweened between two
 * stops by Morph's tween, and its looks (a state's colour) with their shares.
 */
import type { CanvasElement } from '../../types'
import type { FixedObject, FixedFlyThrough, FixedState } from '../../types-fly-through'
import { morphTween } from '../../animation/morph'
import { mixColors } from '../../utils/color'
import { span, type PlaneShot } from '../kind'
import type { Track } from '../track'

/** an object drawn in one colour: its element with that colour, unturned, opaque */
export interface FixedLook {
  /** unique within the fly-through: the markup's id prefix and the runtime's art key */
  key: string
  element: CanvasElement
  /** the colour this look draws (a shape's fill, a text's colour); absent for other elements */
  colour?: string
}

/** an object at a driver value: its box, turn and opacity, and its looks with their shares */
export interface FixedObjectAt {
  object: FixedObject
  element: CanvasElement
  looks: { look: FixedLook; weight: number }[]
}

const NUMBERS = ['x', 'y', 'width', 'height', 'rotation', 'opacity'] as const

/** the colour field a state sets for this element (a shape's fill, a text's colour) */
const colourField = (el: CanvasElement): 'fill' | 'color' | null =>
  el.type === 'shape' ? 'fill' : el.type === 'text' ? 'color' : null

/** the element's own colour, when it is a plain one */
function ownColour(el: CanvasElement): string | undefined {
  const field = colourField(el)
  const own = field ? (el as unknown as Record<string, unknown>)[field] : undefined
  return typeof own === 'string' ? own : undefined
}

/** the art key and id prefix of a look: the element's id, and the colour when it is a state's */
const lookKey = (id: string, colour: string | undefined) =>
  `fx-${(colour === undefined ? id : `${id}|${colour}`).replace(/[^\w-]/g, '_')}-`

/** the object drawn in a state's colour (the element's own without one) */
function lookOf(object: FixedObject, state?: FixedState): FixedLook {
  const el = object.element
  const field = colourField(el)
  const asked = field ? state?.[field] : undefined
  const colour = asked ?? ownColour(el)
  const own = asked === undefined || asked === ownColour(el)
  return {
    key: lookKey(el.id, own ? undefined : asked),
    element: {
      ...el,
      ...(own || !field ? {} : { [field]: asked }),
      opacity: 1,
      rotation: 0,
    } as CanvasElement,
    ...(colour !== undefined ? { colour } : {}),
  }
}

/** every look an object shows at some stop (its own first) */
export function objectLooks(object: FixedObject): FixedLook[] {
  const out = new Map<string, FixedLook>()
  for (const state of [undefined, ...Object.values(object.states ?? {})]) {
    const look = lookOf(object, state)
    if (!out.has(look.key)) out.set(look.key, look)
  }
  return [...out.values()]
}

/** the element with a state's numbers */
function withState(el: CanvasElement, state: FixedState): CanvasElement {
  const out = { ...el }
  for (const key of NUMBERS) {
    const v = state[key]
    if (typeof v === 'number') out[key] = v
  }
  return out
}

/** `a` moved towards `b` by `p`: Morph's tween of the box, the looks' shares blended */
function mix(a: FixedObjectAt, b: FixedObjectAt, p: number): FixedObjectAt {
  if (p <= 0) return a
  if (p >= 1) return b
  const looks = new Map<string, { look: FixedLook; weight: number }>()
  for (const [list, k] of [
    [a.looks, 1 - p],
    [b.looks, p],
  ] as const)
    for (const { look, weight } of list) {
      const seen = looks.get(look.key)
      if (seen) seen.weight += weight * k
      else looks.set(look.key, { look, weight: weight * k })
    }
  return {
    object: a.object,
    element: morphTween(a.element, b.element, p),
    looks: [...looks.values()],
  }
}

/** the object at stop `index`: its key there, or between the nearest keys (13.2) */
export function objectAtStop(object: FixedObject, track: Track, index: number): FixedObjectAt {
  // the first stop without a key of its own shows the element as it is (13.2)
  const keys = track.stops.flatMap((s, i) => (i === 0 || object.states?.[s.id] ? [i] : []))
  const at = (i: number | undefined): FixedObjectAt => {
    const state = i === undefined ? undefined : object.states?.[track.stops[i]!.id]
    return {
      object,
      element: state ? withState(object.element, state) : object.element,
      looks: [{ look: lookOf(object, state), weight: 1 }],
    }
  }
  const before = keys.filter((k) => k <= index).at(-1)
  const after = keys.find((k) => k >= index)
  if (before === undefined) return at(after)
  if (after === undefined || after === before) return at(before)
  return mix(at(before), at(after), (index - before) / (after - before))
}

/** the looks' colours blended by their shares, as the layer draws them over one another */
export function shownColour(at: FixedObjectAt): string | undefined {
  let colour: string | undefined
  let sum = 0
  for (const { look, weight } of at.looks) {
    if (look.colour === undefined || weight <= 0) continue
    sum += weight
    colour = colour === undefined ? look.colour : mixColors(colour, look.colour, weight / sum)
  }
  return colour
}

/** the object at driver `t`: between the two stops around it, by Morph's tween */
export function objectAt(object: FixedObject, track: Track, t: number): FixedObjectAt {
  // a jump (11.1) is one move from the stop it leaves to the one it arrives at
  const { a, b, u } = span(track, t)
  const from = objectAtStop(object, track, a)
  return u > 0 ? mix(from, objectAtStop(object, track, b), u) : from
}

/** every shown object at `t`, in drawing order */
export const sceneAt = (flyThrough: FixedFlyThrough, track: Track, t: number): FixedObjectAt[] =>
  (flyThrough.objects ?? []).filter((o) => !o.element.hidden).map((o) => objectAt(o, track, t))

/**
 * The opacity of each look drawn over the ones before it so that the result is their blend
 * by `weights`: the first opaque, each later one its share of the weight so far
 */
export function lookOpacities(weights: readonly number[]): number[] {
  let sum = 0
  return weights.map((w) => {
    sum += w
    return sum > 0 ? w / sum : 0
  })
}

/** the slides cross-fade, as Morph fades the elements the two slides do not share (13.4) */
export function fixedPlanes(track: Track, t: number): PlaneShot[] {
  const { a, b, u } = span(track, t)
  if (u <= 0) return [{ index: a, transform: 'none', opacity: 1, z: 1 }]
  if (u >= 1) return [{ index: b, transform: 'none', opacity: 1, z: 1 }]
  return [
    { index: a, transform: 'none', opacity: 1 - u, z: 1 },
    { index: b, transform: 'none', opacity: u, z: 2 },
  ]
}
