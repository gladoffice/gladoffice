// SPDX-License-Identifier: Apache-2.0
// The camera's way over an element (docs/spec/video.md, 15), as the sampler plays it.
import { expect, it } from 'vitest'
import { setEffects } from '../animation/effects'
import { sampleTimeline } from '../animation/sample'
import { buildTimeline } from '../animation/timeline-build'
import { pageContext } from '../animation/timeline'
import { createDocument, createShape } from '../utils/factory'
import { stopsBetween, zoomSteps, type ZoomStop } from './zoom-path'

const BOX = { width: 1600, height: 900 }
const stop = (at: number, until: number, x = 50, y = 50, scale = 2): ZoomStop => ({
  at,
  until,
  x,
  y,
  scale,
})

/** the element's scale, and where a place of it (%) is seen in its box (%), at a time */
function played(stops: ZoomStop[], length = 20_000) {
  const doc = createDocument({ width: 1600, height: 900 })
  doc.kind = 'video'
  const page = doc.pages[0]!
  page.advanceAfter = length
  const el = createShape({ x: 0, y: 0, ...BOX })
  const steps = zoomSteps(stops, BOX, length, 0)
  setEffects(el, steps)
  page.elements = [el]
  const timeline = buildTimeline(page, pageContext(doc, page))
  return {
    steps,
    at(ms: number) {
      const f = sampleTimeline(timeline, ms).get(el.id)
      const scale = f?.scale ?? 1
      const seen = (x: number, y: number) => [
        Math.round((50 + (x - 50) * scale + ((f?.x ?? 0) / BOX.width) * 100) * 10) / 10,
        Math.round((50 + (y - 50) * scale + ((f?.y ?? 0) / BOX.height) * 100) * 10) / 10,
      ]
      return { scale, seen }
    },
  }
}

it('the camera is on each place at its time and back at rest after it', () => {
  const { steps, at } = played([stop(2000, 5000, 40, 60), stop(9000, 12_000, 65, 35, 1.6)])
  expect(steps).toHaveLength(2)
  expect(at(1000).scale).toBe(1)
  for (const ms of [2000, 3500, 5000]) {
    expect(at(ms).scale).toBeCloseTo(2, 2)
    expect(at(ms).seen(40, 60)).toEqual([50, 50])
  }
  expect(at(7000)).toMatchObject({ scale: 1 })
  expect(at(7000).seen(40, 60)).toEqual([40, 60])
  expect(at(10_000).seen(65, 35)).toEqual([50, 50])
  expect(at(13_000).scale).toBe(1)
})

it('the zoomed element covers its own box, also for a place at the edge', () => {
  const { at } = played([stop(1000, 4000, 98, 2)])
  for (let ms = 0; ms <= 6000; ms += 100) {
    const [left, top] = at(ms).seen(0, 0)
    const [right, bottom] = at(ms).seen(100, 100)
    expect(left).toBeLessThanOrEqual(0)
    expect(top).toBeLessThanOrEqual(0)
    expect(right).toBeGreaterThanOrEqual(100)
    expect(bottom).toBeGreaterThanOrEqual(100)
  }
  expect(at(2000).seen(100, 0)).toEqual([100, 0])
})

it('it goes straight from place to place when there is no time to zoom out', () => {
  const { steps, at } = played([stop(1000, 3000, 30, 50), stop(4000, 6000, 70, 50)])
  expect(steps).toHaveLength(1)
  expect(at(3500).scale).toBeCloseTo(2, 2)
  expect(at(5000).seen(70, 50)).toEqual([50, 50])
})

it("a zoom at the scene's end stays until the cut", () => {
  const { steps, at } = played([stop(8000, 9900)], 10_000)
  expect(steps[0]!.at! + steps[0]!.duration).toBeLessThanOrEqual(10_000)
  expect(at(9950).scale).toBeCloseTo(2, 2)
})

it('a zoom may begin with the scene', () => {
  expect(played([stop(0, 3000)]).at(0).scale).toBeCloseTo(2, 2)
})

it('the camera does not jump where a longer recording is cut, wherever the cut falls', () => {
  const cut = 10_000
  // the cut itself among them
  for (let shift = 2000; shift <= 12_000; shift += 50)
    for (const rest of [400, 900, 3000]) {
      const all = [
        stop(shift, shift + 1500, 30, 40),
        stop(shift + 1500 + rest, shift + 3000 + rest, 60, 55, 1.5),
      ]
      const before = played(stopsBetween(all, 0, cut), cut)
      const after = played(stopsBetween(all, cut, 2 * cut), cut)
      const [a, b] = [before.at(cut - 0.01), after.at(0)]
      expect(b.scale, `${shift} ${rest}`).toBeCloseTo(a.scale, 2)
      expect(b.seen(40, 40)).toEqual(a.seen(40, 40))
      // each place is still looked at in the middle of its time
      for (const { at, until, x, y } of all) {
        const ms = (at + until) / 2
        const seen = ms < cut ? before.at(ms) : after.at(ms - cut)
        expect(seen.seen(x, y), `${shift} ${rest} ${ms}`).toEqual([50, 50])
      }
    }
})

it('more places than a step holds go on in the next one', () => {
  const many = Array.from({ length: 40 }, (_, i) => stop(1000 + i * 2000, 2200 + i * 2000))
  const { steps } = played(many, 120_000)
  expect(steps).toHaveLength(2)
  expect(steps[0]!.at! + steps[0]!.duration).toBeLessThanOrEqual(steps[1]!.at!)
})
