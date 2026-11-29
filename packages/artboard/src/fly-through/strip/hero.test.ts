// SPDX-License-Identifier: Apache-2.0
// @vitest-environment node
// The platformer hero's frames (docs/spec/fly-through.md, 3.1): the asset's own poses laid over the
// rig's for the rest and jump frames, and an extra bone on the root that stays under the feet.
import { describe, expect, it } from 'vitest'
import { MOTIONS, RIGS } from '../../rig/library'
import { chooseTheme } from './choose'
import { sampleHeroFrames } from './hero'
import { hasLibrary, readLibraryAsset } from './testing'

const rig = RIGS['humanoid-v1']!
const motions = MOTIONS['humanoid-v1']!

type Frames = Record<string, Record<string, number[]>>

/** a small standing humanoid on the 1000 box: ground 940, feet tips 930, a board on the root */
function asset(poses: Record<string, Record<string, number>> = {}, board = true): string {
  const bone = (pivot: number[], more: object = {}) => ({ pivot, ...more })
  const meta = {
    format: 'glad-svg-asset',
    id: 'test-hero',
    view: 'side',
    rig: 'humanoid-v1',
    ground: 940,
    bones: {
      root: bone([500, 940]),
      hips: bone([500, 560]),
      'thigh-l': bone([510, 560]),
      'shin-l': bone([510, 750]),
      'foot-l': bone([510, 900], { tip: [580, 930] }),
      'thigh-r': bone([490, 560]),
      'shin-r': bone([490, 750]),
      'foot-r': bone([490, 900], { tip: [560, 930] }),
      // a cape on the hips follows them
      'x-cape': { parent: 'hips', pivot: [500, 400] },
      ...(board ? { 'x-board': { parent: 'root', pivot: [500, 932], tip: [800, 895] } } : {}),
    },
    poses,
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${JSON.stringify(
    meta,
  )}</gladoffice:asset></metadata></svg>`
}

const frames = (svg: string): Frames => sampleHeroFrames(svg, rig, motions)!

const degrees = (m: number[]) => (Math.atan2(m[1]!, m[0]!) * 180) / Math.PI
const at = (m: number[], x: number, y: number): [number, number] => [
  m[0]! * x + m[2]! * y + m[4]!,
  m[1]! * x + m[3]! * y + m[5]!,
]

/** the lowest point of the feet in a frame (the asset's own pivots and tips) */
function lowestFoot(frame: Record<string, number[]>, svg: string): number {
  const meta = JSON.parse(/<gladoffice:asset[^>]*>([\s\S]*?)<\/gladoffice:asset>/.exec(svg)![1]!)
  return Math.max(
    ...['foot-l', 'foot-r'].flatMap((id) =>
      [meta.bones[id].pivot, meta.bones[id].tip].map(
        ([x, y]: number[]) => at(frame[id]!, x!, y!)[1],
      ),
    ),
  )
}

const FRAMES = [
  ...Array.from({ length: 8 }, (_, i) => `walk-${i}`),
  'jump-crouch',
  'jump-up',
  'jump-down',
  'land',
  'idle',
]

describe("a hero's frames", () => {
  it("a hero's idle and jump frames are the rig's poses with the asset's own laid over them", () => {
    const plain = frames(asset())
    expect(Object.keys(plain)).toEqual(FRAMES)
    // the rig's own: the setup pose at rest (only the lowest foot's drop to the ground line)
    expect(plain.idle!.hips).toEqual([1, 0, 0, 1, 0, 10])
    expect(degrees(plain['jump-up']!['thigh-l']!)).toBeCloseTo(5, 1)
    expect(degrees(plain['jump-crouch']!['thigh-l']!)).toBeCloseTo(-45, 1)
    // the shin turns with its thigh: -40 and 70 degrees
    expect(degrees(plain.land!['shin-r']!)).toBeCloseTo(30, 1)

    // the asset's own, bone by bone: the rest of the rig's pose stays
    const own = frames(asset({ idle: { hips: 80 }, 'jump-up': { 'thigh-l': -50 } }))
    expect(degrees(own.idle!.hips!)).toBeCloseTo(80, 1)
    expect(degrees(own['jump-up']!['thigh-l']!)).toBeCloseTo(-50, 1)
    expect(degrees(own['jump-up']!['thigh-r']!)).toBeCloseTo(5, 1)
    // the other frames are the rig's
    expect(degrees(own['jump-crouch']!['thigh-l']!)).toBeCloseTo(-45, 1)
    expect(own['walk-3']).toEqual(plain['walk-3'])
  })

  it('an extra bone on the root stays under the lowest foot in every frame, one on a bone follows it', () => {
    const svg = asset({ idle: { hips: 80 }, 'jump-down': { 'thigh-l': -80, 'shin-l': 110 } })
    const all = frames(svg)
    for (const name of FRAMES) {
      const frame = all[name]!
      // the board keeps the place the setup pose has it in with the lowest foot on the ground line
      expect(frame['x-board'], name).toEqual([1, 0, 0, 1, 0, 10])
      expect(
        Math.abs(at(frame['x-board']!, 500, 932)[1] - lowestFoot(frame, svg)),
        name,
      ).toBeLessThan(5)
      // a cape on the hips goes where they go
      expect(frame['x-cape'], name).toEqual(frame.hips)
    }
  })
})

describe.skipIf(!hasLibrary)('a hero picked again', () => {
  const picked = async (theme: string): Promise<{ frames: Frames; svg: string }> => {
    const flyThrough = await chooseTheme(undefined, theme, readLibraryAsset)
    return { frames: flyThrough.hero!.frames!, svg: flyThrough.assets![flyThrough.hero!.asset]! }
  }

  it("a hero picked again rests in its asset's own idle pose: the swimmer lies flat", async () => {
    const { frames: swimmer } = await picked('pool')
    // the body lies along the water (the walk's stroke is 76 degrees about the hips)
    expect(degrees(swimmer['walk-0']!.hips!)).toBeGreaterThan(60)
    for (const name of ['idle', 'jump-crouch', 'jump-up', 'jump-down', 'land'])
      expect(degrees(swimmer[name]!.hips!), name).toBeGreaterThan(60)
  })

  it("an extra bone on the root stays under the lowest foot in every frame: the surf rider's board", async () => {
    const { frames: rider, svg } = await picked('surf-sea')
    expect(Object.keys(rider['idle']!)).toContain('x-board')
    const board = JSON.parse(/<gladoffice:asset[^>]*>([\s\S]*?)<\/gladoffice:asset>/.exec(svg)![1]!)
      .bones['x-board'].pivot as number[]
    for (const name of FRAMES) {
      const frame = rider[name]!
      const gap = at(frame['x-board']!, board[0]!, board[1]!)[1] - lowestFoot(frame, svg)
      // under the sole, a hand's breadth at most (the gate's 30 units), never 181 away
      expect(Math.abs(gap), name).toBeLessThan(12)
    }
    // at rest the rider keeps its surf stance on the board
    expect(degrees(rider['idle']!['thigh-r']!)).toBeLessThan(-20)
  })
})
