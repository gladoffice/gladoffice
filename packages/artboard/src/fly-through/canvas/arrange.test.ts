// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { CanvasFlyThrough } from '../../types-fly-through'
import { flyThroughTrack } from '../track'
import { arrangeBoards } from './arrange'
import { canvasBoards } from './camera'

const frame = { width: 960, height: 540 }
const refs = ['a', 'b', 'c'].map((id) => ({ id }))
const track = (flyThrough: CanvasFlyThrough) => flyThroughTrack(flyThrough, refs, frame)
const diagonal = Math.hypot(1920, 1080)

describe('arranging canvas boards', () => {
  it('aligning boards moves their boxes as the design editor aligns elements', () => {
    const turned = {
      x: 3500,
      y: 100,
      rotation: 90,
      scale: 0.75,
      fill: '#abc',
      shape: 'rect',
      future: true,
    }
    const flyThrough: CanvasFlyThrough = { kind: 'canvas', boards: { b: turned } }
    const tr = track(flyThrough)
    expect(arrangeBoards(flyThrough, tr, ['b', 'a'], 'align', { align: 'left' })).toBe(true)
    expect(flyThrough.boards?.a).toBeUndefined()
    expect(flyThrough.boards?.b).toEqual({ ...turned, x: 405 })
    expect(canvasBoards(flyThrough, tr)[2]).toMatchObject({ x: 3500, y: 1450 })
    expect(arrangeBoards(flyThrough, tr, ['a', 'b'], 'align', { align: 'left' })).toBe(false)
  })

  it('distributing three boards spaces their boxes evenly', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { a: { x: 0, y: 100 }, b: { x: 2500, y: 200, scale: 0.5 }, c: { x: 8000, y: 300 } },
    }
    const tr = track(flyThrough)
    expect(arrangeBoards(flyThrough, tr, ['c', 'a'], 'distribute', { axis: 'h' })).toBe(false)
    expect(arrangeBoards(flyThrough, tr, ['c', 'a', 'b'], 'distribute', { axis: 'h' })).toBe(true)
    expect(canvasBoards(flyThrough, tr).map(({ x, y }) => [x, y])).toEqual([
      [0, 100],
      [4000, 200],
      [8000, 300],
    ])
  })

  it('arranging in a circle spaces the boards from the top clockwise without overlap', () => {
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { a: { x: 0, y: 0 }, b: { x: 100, y: 100 }, c: { x: 200, y: 0 } },
    }
    const tr = track(flyThrough)
    expect(arrangeBoards(flyThrough, tr, ['c', 'b', 'a'], 'circle', {})).toBe(true)
    const [a, b, c] = canvasBoards(flyThrough, tr)
    const chord = 1.1 * diagonal
    const radius = chord / Math.sqrt(3)
    expect(a).toMatchObject({ x: 100, y: expect.closeTo(50 - radius) })
    expect(b).toMatchObject({
      x: expect.closeTo(100 + chord / 2),
      y: expect.closeTo(50 + radius / 2),
    })
    expect(c).toMatchObject({
      x: expect.closeTo(100 - chord / 2),
      y: expect.closeTo(50 + radius / 2),
    })
    expect(Math.hypot(b!.x - c!.x, b!.y - c!.y)).toBeCloseTo(chord)
  })

  it('the clearly largest board stays at the centre and the others orbit it', () => {
    const centre = { x: 100, y: 150, scale: 1.5 }
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { a: { x: 120, y: 0 }, b: centre, c: { x: 0, y: 80 } },
    }
    const tr = track(flyThrough)
    const radius = 0.55 * (1.5 + 1) * diagonal
    expect(arrangeBoards(flyThrough, tr, ['a', 'b', 'c'], 'circle', {})).toBe(true)
    expect(flyThrough.boards?.b).toEqual(centre)
    expect(flyThrough.boards?.a).toMatchObject({ x: 100, y: expect.closeTo(150 - radius) })
    expect(flyThrough.boards?.c).toMatchObject({
      x: expect.closeTo(100),
      y: expect.closeTo(150 + radius),
    })

    const defaults: CanvasFlyThrough = { kind: 'canvas' }
    const defaultTrack = track(defaults)
    const [, b, c] = canvasBoards(defaults, defaultTrack)
    expect(arrangeBoards(defaults, defaultTrack, ['a', 'b'], 'circle', { center: 'b' })).toBe(true)
    expect(canvasBoards(defaults, defaultTrack)).toEqual([
      { ...b, y: expect.closeTo(b!.y - 1.1 * diagonal) },
      b,
      c,
    ])
  })
})
