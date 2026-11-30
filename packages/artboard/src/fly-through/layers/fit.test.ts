// SPDX-License-Identifier: Apache-2.0
// The layers a road, a 3D object and a 3D space take (docs/spec/fly-through.md, 12.1).
import { describe, expect, it } from 'vitest'
import type { FlyThroughBackLayer } from '../../types-fly-through'
import {
  drawnLayers,
  isSkyLayer,
  isStandingLayer,
  layerFits,
  misfitLayers,
  newPictureLayer,
} from './fit'

const GRADIENT: FlyThroughBackLayer = { colors: ['#03050f', '#1a2150'], depth: 0 }
const MOON: FlyThroughBackLayer = { asset: 'moon', align: 'top', height: 0.4 }
const CRATERS: FlyThroughBackLayer = { asset: 'craters', height: 0.4 }
const HILLS: FlyThroughBackLayer = { asset: 'hills', depth: 0.2, height: 0.5, mirror: true }
const PIECES: FlyThroughBackLayer = { pieces: { assets: ['a'], every: 900, lift: [0, 0] } }

describe('the layers a road, a 3D object and a 3D space take', () => {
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
    expect(isSkyLayer(CRATERS)).toBe(false)
    expect(isSkyLayer({ asset: 'sky', repeat: 'none' })).toBe(false)
    expect(isSkyLayer({ ...MOON, height: 0.6 })).toBe(false)
    expect(isSkyLayer({ ...MOON, lift: -0.2 })).toBe(false)
    expect(isSkyLayer({ ...MOON, repeat: 'y' })).toBe(false)
    expect(isSkyLayer(PIECES)).toBe(false)
    // nothing to draw
    expect(isSkyLayer({ depth: 0 })).toBe(false)
  })

  it('a standing layer is any gradient or picture at depth 0, ground included', () => {
    expect(isStandingLayer(GRADIENT)).toBe(true)
    expect(isStandingLayer(MOON)).toBe(true)
    expect(isStandingLayer(CRATERS)).toBe(true)
    expect(isStandingLayer({ src: 'data:image/png;base64,AA==', repeat: 'none' })).toBe(true)
    expect(isStandingLayer(HILLS)).toBe(false)
    expect(isStandingLayer(PIECES)).toBe(false)
    expect(isStandingLayer({ depth: 0 })).toBe(false)
  })

  it('a road draws only its sky layers, a 3D object and a 3D space only their standing layers', () => {
    const layers = [GRADIENT, HILLS, MOON, CRATERS]
    expect(drawnLayers({ kind: 'road', layers })).toEqual([GRADIENT, MOON])
    expect(drawnLayers({ kind: 'model', layers })).toEqual([GRADIENT, MOON, CRATERS])
    expect(drawnLayers({ kind: 'space', layers })).toEqual([GRADIENT, MOON, CRATERS])
    expect(drawnLayers({ kind: 'canvas', layers })).toBe(layers)
    expect(drawnLayers({ kind: 'road' })).toBeUndefined()
    expect(misfitLayers({ kind: 'road', layers })).toEqual([1, 3])
    expect(misfitLayers({ kind: 'model', layers })).toEqual([1])
    expect(misfitLayers({ kind: 'space', layers })).toEqual([1])
    expect(misfitLayers({ kind: 'strip', layers })).toEqual([])
    expect(layerFits('strip', PIECES)).toBe(true)
    for (const kind of ['road', 'model', 'space'])
      expect(layerFits(kind, newPictureLayer(kind, { asset: 'moon' }))).toBe(true)
    expect(newPictureLayer('model', { asset: 'craters' })).toEqual({ asset: 'craters', depth: 0 })
    expect(newPictureLayer('canvas', { asset: 'moon' })).toEqual({ asset: 'moon', depth: 0.3 })
  })
})
