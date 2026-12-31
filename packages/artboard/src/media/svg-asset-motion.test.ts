// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// A library asset with a ready motion (docs/spec/svg-asset-library.md, 10).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Keyframe } from '../animation/effects/keyframes'
import type { ElementAnimation, GroupElement } from '../types'
import { createDocument } from '../utils/factory'
import { svgDataUrl } from './artwork'
import { movingAsset, movingAssetElement, rigMotionIds, type MovingAsset } from './svg-asset-motion'

const WALKER = readFileSync(
  resolve(process.cwd(), '../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg'),
  'utf8',
)

/** a post that leans, a lamp on it that blinks and swells, and a wheel */
const meta = {
  format: 'glad-svg-asset',
  id: 'objects-test-flat-cut',
  name: 'Test',
  rig: 'parts',
  view: 'side',
  bones: {
    post: { parent: null, pivot: [500, 1000] },
    lamp: { parent: 'post', pivot: [500, 200] },
    wheel: { parent: null, pivot: [100, 900] },
  },
  motions: {
    lean: {
      duration: 1000,
      loop: false,
      keys: [
        { time: 0, values: {}, ease: 'linear' },
        { time: 1000, values: { post: 90, 'post.scaleX': 2, 'lamp.opacity': 0, 'post.x': 10 } },
      ],
    },
    roll: { duration: 800, loop: true, keys: [{ time: 0, values: {} }], spin: { wheel: -2 } },
  },
}
const PARTS = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${JSON.stringify(meta)}</gladoffice:asset></metadata>
<g data-gladoffice-bone="post"><rect x="480" y="200" width="40" height="800" fill="#111111"/></g>
<g data-gladoffice-bone="lamp"><rect x="450" y="150" width="100" height="100" fill="#eeee11"/></g>
<g data-gladoffice-bone="wheel"><circle cx="100" cy="900" r="50" fill="#111111"/></g></svg>`

const moving = (svg: string, motion: string, width = 500): MovingAsset => {
  const made = movingAsset(svg, motion, { width })
  if ('error' in made) throw new Error(made.error)
  return made
}
const stepOf = (made: MovingAsset, part: string): ElementAnimation | undefined =>
  (made.group.children.find((c) => c.name === part) as GroupElement).animations?.[0]
const keysOf = (made: MovingAsset, part: string): Keyframe[] =>
  JSON.parse(String(stepOf(made, part)!.params!.kf))

describe('a ready motion', () => {
  it("a parts asset's own motion becomes a keyframes step on each part that moves", () => {
    const made = moving(PARTS, 'lean')
    expect(stepOf(made, 'post')).toMatchObject({
      effect: 'keyframes',
      duration: 1000,
      trigger: 'auto',
    })
    // px of the page: 10 viewBox units at half size
    expect(keysOf(made, 'post')).toEqual([
      { offset: 0, x: 0, rotate: 0, sx: 1 },
      { offset: 1, x: 5, rotate: 90, sx: 2 },
    ])
    expect(stepOf(made, 'wheel')).toBeUndefined()
    expect(made.travel).toBe(0)
  })

  it('a moved parent carries its children, its scale and opacity stay its own', () => {
    const lamp = keysOf(moving(PARTS, 'lean'), 'lamp')
    // 800 units above the post's foot, laid flat to the right: 800 + 10 across, 800 down
    expect(lamp.at(-1)).toEqual({ offset: 1, x: 405, y: 400, rotate: 90, opacity: 0 })
    // the arc between, not a straight line
    const half = lamp.reduce((a, b) =>
      Math.abs(b.offset - 0.5) < Math.abs(a.offset - 0.5) ? b : a,
    )
    expect(half.y!).toBeLessThan(160)
  })

  it('a wheel spins whole turns through its loop', () => {
    const made = moving(PARTS, 'roll')
    expect(stepOf(made, 'wheel')!.trigger).toBe('loop')
    expect(keysOf(made, 'wheel')).toEqual([
      { offset: 0, rotate: 0 },
      { offset: 1, rotate: -720 },
    ])
  })

  it('a figure on a standard rig walks with a planted foot on the ground, and says how fast', () => {
    expect(rigMotionIds('humanoid-v1', 'side')).toContain('walk')
    expect(rigMotionIds('humanoid-v1', 'front')).not.toContain('walk')
    const made = moving(WALKER, 'walk', 1000)
    expect(made.travel).toBeGreaterThan(300)
    expect(made.travel).toBeLessThan(1500)
    // the two legs do the same half a cycle apart, and the loop closes
    for (const part of ['thigh-l', 'thigh-r', 'foot-l', 'foot-r', 'head']) {
      const kf = keysOf(made, part)
      expect(kf.length).toBeLessThanOrEqual(64)
      expect({ ...kf.at(-1), offset: 0 }).toEqual(kf[0])
    }
    const once = moving(WALKER, 'jump')
    expect(stepOf(once, 'head')!.trigger).toBe('auto')
    // the jump leaves the ground
    expect(Math.min(...keysOf(once, 'hips').map((k) => k.y!))).toBeLessThan(-30)
  })

  it('a placed asset keeps the pack it was read from', () => {
    const doc = createDocument({ width: 1000, height: 1000 })
    const src = svgDataUrl(PARTS)
    const place = { motion: 'roll', pack: 'pack-1' }
    const made = movingAssetElement(doc, doc.pages[0]!, src, 'Test', place)
    expect(made).toMatchObject({ element: { assetPack: 'pack-1' } })
  })

  it('an unknown motion names those the asset has', () => {
    const made = movingAsset(PARTS, 'fly', { width: 100 })
    expect(made).toEqual({
      error: 'objects-test-flat-cut has no motion "fly": use one of lean, roll',
    })
    // a name every object has is not a motion
    expect(movingAsset(PARTS, 'constructor', { width: 100 })).toHaveProperty('error')
  })
})
