// SPDX-License-Identifier: Apache-2.0
// The fixed camera's states and tween (docs/spec/fly-through.md, 13.2 and 13.3).
import { describe, expect, it } from 'vitest'
import type { FixedObject, FixedFlyThrough } from '../../types-fly-through'
import { createShape } from '../../utils/factory'
import { jumpTrack, flyThroughTrack } from '../track'
import { kind } from './index'
import { lookOpacities, objectAt, objectAtStop } from './scene'

const frame = { width: 1920, height: 1080 }
const refs = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))
const sun = (): FixedObject => ({
  element: {
    ...createShape({ fill: '#ffcc00' }),
    id: 'sun',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    rotation: 0,
    opacity: 1,
  },
  states: {
    b: { x: 400, y: 200 },
    d: { x: 800, y: 600, opacity: 0, fill: '#000000' },
  },
})
const flyThrough = (): FixedFlyThrough => ({ kind: 'fixed', objects: [sun()] })
const track = (refsIn = refs) => flyThroughTrack(flyThrough(), refsIn, frame)
const box = (o: { element: { x: number; y: number; opacity: number } }) => [
  o.element.x,
  o.element.y,
  o.element.opacity,
]

describe('the fixed camera', () => {
  it('a stop with a key shows it, a stop between two keys lies between them, the first stop the element, after the last key that key', () => {
    const t = track()
    // the first stop without a key: the element as it is
    expect(box(objectAtStop(sun(), t, 0))).toEqual([0, 0, 1])
    expect(box(objectAtStop(sun(), t, 1))).toEqual([400, 200, 1])
    // halfway between the keys at b and d
    expect(box(objectAtStop(sun(), t, 2))).toEqual([600, 400, 0.5])
    expect(box(objectAtStop(sun(), t, 3))).toEqual([800, 600, 0])
    // after the last key: that key's
    expect(box(objectAtStop(sun(), t, 4))).toEqual([800, 600, 0])
    // no key at all: the element's own
    const bare = { element: sun().element }
    expect(box(objectAtStop(bare, t, 3))).toEqual([0, 0, 1])
  })

  it('a slide inserted between two stops takes the in-between state', () => {
    const inserted = [{ id: 'a' }, { id: 'b' }, { id: 'new' }, { id: 'd' }]
    expect(box(objectAtStop(sun(), track(inserted), 2))).toEqual([600, 400, 0.5])
  })

  it('in a move the objects tween between the two stops’ states', () => {
    const t = track()
    expect(box(objectAt(sun(), t, 1.5))).toEqual([500, 300, 0.75])
    expect(box(objectAt(sun(), t, 3))).toEqual([800, 600, 0])
  })

  it("a colour change cross-fades the object's looks at the share of the way", () => {
    const t = track()
    const looks = (at: number) => objectAt(sun(), t, at).looks.map((l) => [l.look.colour, l.weight])
    expect(looks(1)).toEqual([['#ffcc00', 1]])
    // stop c lies halfway between b (the element's fill) and d (black)
    expect(looks(2)).toEqual([
      ['#ffcc00', 0.5],
      ['#000000', 0.5],
    ])
    expect(looks(2.5)).toEqual([
      ['#ffcc00', 0.25],
      ['#000000', 0.75],
    ])
    // the later look over the earlier: opacities that blend to those weights
    expect(lookOpacities([0.25, 0.75])).toEqual([1, 0.75])
    expect(lookOpacities([0, 1])).toEqual([0, 1])
  })

  it('a direct jump tweens the objects straight from the stop it leaves to the one it arrives at', () => {
    // stop a shows the element (0, 0), stop e the last key (800, 600): halfway, halfway between them
    expect(box(objectAt(sun(), jumpTrack(track(), 0, 4), 2))).toEqual([400, 300, 0.5])
    expect(kind.planes(jumpTrack(track(), 0, 4), 1)[1]).toMatchObject({ index: 4, opacity: 0.25 })
  })

  it('planes cross-fade the leaving and the arriving slide, the arriving in front', () => {
    const t = track()
    expect(kind.planes(t, 1)).toEqual([{ index: 1, transform: 'none', opacity: 1, z: 1 }])
    expect(kind.planes(t, 1.25)).toEqual([
      { index: 1, transform: 'none', opacity: 0.75, z: 1 },
      { index: 2, transform: 'none', opacity: 0.25, z: 2 },
    ])
  })
})
