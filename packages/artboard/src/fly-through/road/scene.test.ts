// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { layerSeeds, placer, strandPoints } from '../../lightfield/forms'
import { fieldAt } from '../../lightfield/params'
import type { LightField } from '../../types-lightfield'
import type { RoadFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { fieldCamera } from './camera'
import { cameraAt } from './space'
import { sceneField } from './scene'
import { ROAD_THEMES } from './themes'

const FRAME = { width: 1920, height: 1080 }
const road = (theme: string, extra: Partial<RoadFlyThrough> = {}): RoadFlyThrough => ({
  kind: 'road',
  theme,
  stops: { b: { bend: 0.6 }, c: { bend: -0.4 } },
  ...extra,
})
const refs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]

/** strand `i` of layer `li` of `field` at a fixed clock, in the world */
function worldStrand(field: LightField, li: number, i: number) {
  const f = fieldAt(field, 0)
  const layer = f.layers[li]!
  const out = new Float32Array(layer.points * 3)
  const along = new Float32Array(layer.points)
  const sd = layerSeeds(layer, f.seed, li)
  strandPoints(layer, sd, i, layer.count, 0, out, along)
  const place = placer(layer, 0)
  for (let j = 0; j < layer.points; j++) place(out, j * 3, sd.h[i]!)
  return out
}

describe('depth road scenery', () => {
  it("the night field, the default space's, is lifted so boards stay readable", () => {
    const night = ROAD_THEMES.find((t) => t.id === 'night')!.field
    expect(night.background).toBe('#08122a')
    expect(night.layers.find((l) => l.kind === 'glow')?.alpha).toBe(0.35)
  })

  it("the light field's camera follows the road's in every theme and in a fly-through's own field", () => {
    const own: LightField = { layers: [{ kind: 'glow', z: -5000 }], camera: { focus: 900 } }
    for (const flyThrough of [
      ...ROAD_THEMES.map((th) => road(th.id)),
      road('neon', { field: own }),
    ]) {
      const track = flyThroughTrack(flyThrough, refs, FRAME)
      for (const t of [0, 0.5, 1.25, 2]) {
        const f = sceneField(flyThrough, track, t)
        expect(f.camera).toMatchObject(fieldCamera(cameraAt(track, t, flyThrough)))
      }
    }
    // a fly-through's own field keeps its layers where they are and its other camera numbers
    const track = flyThroughTrack(road('neon', { field: own }), refs, FRAME)
    const f = sceneField(road('neon', { field: own }), track, 1.5)
    expect(f.layers).toEqual(own.layers)
    expect(f.camera!.focus).toBe(900)
  })

  it("the light field's camera rises with the road", () => {
    const flyThrough = road('neon', { stops: { b: { rise: 900 }, c: { rise: -300 } } })
    const track = flyThroughTrack(flyThrough, refs, FRAME)
    expect(sceneField(flyThrough, track, 1).camera).toMatchObject({ y: 900, ty: 900 })
    const y = cameraAt(track, 1.5).y
    expect(sceneField(flyThrough, track, 1.5).camera).toMatchObject({ y, ty: y })
  })

  it('the scenery stays in the world as the camera flies through it', () => {
    const flyThrough = road('neon')
    const track = flyThroughTrack(flyThrough, refs, FRAME)
    const neon = ROAD_THEMES[0]!.field.layers[0]!
    const lines = 60 - Math.round((2 * neon.length! * neon.freq!) / 1000)
    // the grid's rings stand still in z (between two of their wraps)
    const ringZ = (t: number) => worldStrand(sceneField(flyThrough, track, t), 0, lines)[2]!
    expect(ringZ(0.31)).toBeCloseTo(ringZ(0.3), 1)
    expect(ringZ(0.3) - sceneField(flyThrough, track, 0.3).layers[0]!.z!).not.toBeCloseTo(
      ringZ(0.31) - sceneField(flyThrough, track, 0.31).layers[0]!.z!,
      0,
    )
    // the tunnel's waves stand still: at one world z a strand is at one place round the tube
    // (no bends, so only the travel moves the layer)
    const night = road('night', { stops: {} })
    const nt = flyThroughTrack(night, refs, FRAME)
    const yAt = (t: number, z: number) => {
      const pts = worldStrand(sceneField(night, nt, t), 0, 3)
      let j = 0
      while (j < pts.length / 3 - 2 && pts[j * 3 + 5]! < z) j++
      const [z0, z1] = [pts[j * 3 + 2]!, pts[j * 3 + 5]!]
      return pts[j * 3 + 1]! + (pts[j * 3 + 4]! - pts[j * 3 + 1]!) * ((z - z0) / (z1 - z0))
    }
    expect(Math.abs(yAt(0.4, -4000) - yAt(0.2, -4000))).toBeLessThan(15)
    expect(Math.abs(yAt(0.4, -4000) - yAt(0.2, -3000))).toBeGreaterThan(15)
    // dust: each cell keeps its slot and its place, the farthest one fading in
    const cells = (t: number) =>
      sceneField(flyThrough, track, t).layers.filter((l) => l.kind === 'dust')
    expect(cells(0.2)).toHaveLength(3)
    const zs = (t: number) => cells(t).map((l) => l.z)
    const a = zs(0.2)
    const b = zs(0.6)
    // a slot either keeps its cell or takes a new one farther ahead
    a.forEach((z, j) => expect(b[j] === z || b[j]! < z!).toBe(true))
    const written = ROAD_THEMES[0]!.field.layers.find((l) => l.kind === 'dust')!.alpha!
    expect(Math.min(...cells(0.2).map((l) => l.alpha!))).toBeLessThan(written)
  })

  it('the light mode draws a third of the strands and specks and no bloom', () => {
    const flyThrough = road('night')
    const track = flyThroughTrack(flyThrough, refs, FRAME)
    const full = sceneField(flyThrough, track, 0.5)
    const light = sceneField(flyThrough, track, 0.5, true)
    expect(light.bloom).toBe(0)
    full.layers.forEach((l, i) => {
      if (l.kind === 'glow') return
      expect(light.layers[i]!.count).toBe(Math.round(l.count! / 3))
    })
  })
})
