// SPDX-License-Identifier: Apache-2.0
// Sky layers on the road and the 3D object (docs/spec/fly-through.md, 12.1).
import { describe, expect, it } from 'vitest'
import type { FlyThroughBackLayer } from '../../types-fly-through'
import { drawnLayers, isSkyLayer, newPictureLayer, notSkyLayers } from './sky'

const GRADIENT: FlyThroughBackLayer = { colors: ['#03050f', '#1a2150'], depth: 0 }
const MOON: FlyThroughBackLayer = { asset: 'moon', align: 'top', height: 0.4 }
const HILLS: FlyThroughBackLayer = { asset: 'hills', depth: 0.2, height: 0.5, mirror: true }

describe('sky layers', () => {
  it('a sky layer stands, has no pieces and is a gradient or a picture in the upper half', () => {
    expect(isSkyLayer(GRADIENT)).toBe(true)
    expect(isSkyLayer({ colors: ['#123'] })).toBe(true)
    expect(isSkyLayer(MOON)).toBe(true)
    expect(isSkyLayer({ ...MOON, repeat: 'none', height: 0.5 })).toBe(true)
    // lifted up, a taller picture still ends above the middle
    expect(isSkyLayer({ ...MOON, height: 0.6, lift: 0.1 })).toBe(true)
    // moving
    expect(isSkyLayer({ ...GRADIENT, depth: 0.2 })).toBe(false)
    expect(isSkyLayer(HILLS)).toBe(false)
    // standing on the bottom edge, covering the frame, or reaching under the horizon
    expect(isSkyLayer({ asset: 'hills', height: 0.3 })).toBe(false)
    expect(isSkyLayer({ asset: 'sky', repeat: 'none' })).toBe(false)
    expect(isSkyLayer({ ...MOON, height: 0.6 })).toBe(false)
    expect(isSkyLayer({ ...MOON, lift: -0.2 })).toBe(false)
    expect(isSkyLayer({ ...MOON, repeat: 'y' })).toBe(false)
    expect(isSkyLayer({ pieces: { assets: ['a'], every: 900, lift: [0, 0] } })).toBe(false)
    // nothing to draw
    expect(isSkyLayer({ depth: 0 })).toBe(false)
  })

  it('a road and a 3D object draw only their sky layers', () => {
    const layers = [GRADIENT, HILLS, MOON]
    expect(drawnLayers({ kind: 'road', layers })).toEqual([GRADIENT, MOON])
    expect(drawnLayers({ kind: 'model', layers })).toEqual([GRADIENT, MOON])
    expect(drawnLayers({ kind: 'canvas', layers })).toBe(layers)
    expect(drawnLayers({ kind: 'road' })).toBeUndefined()
    expect(notSkyLayers({ kind: 'road', layers })).toEqual([1])
    expect(notSkyLayers({ kind: 'space', layers })).toEqual([])
    expect(isSkyLayer(newPictureLayer('road', { asset: 'moon' }))).toBe(true)
    expect(newPictureLayer('canvas', { asset: 'moon' })).toEqual({ asset: 'moon', depth: 0.3 })
  })
})
