// SPDX-License-Identifier: Apache-2.0
// A native SVG asset's part turns about its bone pivot (docs/spec/svg-asset-library.md, 11).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { assetElements } from '../media/svg-asset-native'
import type { ElementAnimation, GroupElement, Page } from '../types'
import { createPage } from '../utils/factory'
import { keyframesParam } from './effects/keyframes'
import { samplePage } from './sample'

const CRATE = readFileSync(
  resolve(process.cwd(), 'src/media/fixtures/objects-crate-shaded-game.svg'),
  'utf8',
)
const CTX = { width: 1920, height: 1080, seed: 'asset' }
const turn = (params: Record<string, string> = {}): ElementAnimation => ({
  effect: 'keyframes',
  duration: 1000,
  delay: 0,
  trigger: 'auto',
  order: 0,
  params: {
    kf: keyframesParam([
      { offset: 0, rotate: 0 },
      { offset: 1, rotate: -30 },
    ]),
    ...params,
  },
})

/** the lid's frame at the end of a Custom motion step on it */
function lidFrame(animation: ElementAnimation, pivot?: [number, number]) {
  const group = assetElements(CRATE, { width: 1000 }).group
  const lid = group.children[1] as GroupElement
  lid.animations = [animation]
  if (pivot) lid.pivot = pivot
  else delete lid.pivot
  const page: Page = { ...createPage(), elements: [group] }
  return samplePage(page, 1000, CTX).get(lid.id)!
}

it('a part keeps its pivot and a Custom motion step turns it about the pivot', () => {
  const lid = assetElements(CRATE, { width: 1000 }).group.children[1] as GroupElement
  expect(lid.pivot).toEqual([0, 100])
  // the hinge (bottom-left corner) stays where it is: as a step that names that origin
  const about = lidFrame(turn(), [0, 100])
  expect(about).toEqual(lidFrame(turn({ origin: '0 100' })))
  expect(about.rotate).toBe(-30)
  // a turn about the centre does not move the box; about the hinge it does
  expect(Math.hypot(about.x ?? 0, about.y ?? 0)).toBeGreaterThan(10)
  // a step's own origin wins over the pivot
  expect(lidFrame(turn({ origin: '50 50' }), [0, 100])).toEqual(lidFrame(turn()))
})
