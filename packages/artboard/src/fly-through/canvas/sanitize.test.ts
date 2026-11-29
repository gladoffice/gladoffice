// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { sanitizeFlyThrough, rekeyFlyThrough } from '../sanitize'
import { pruneFlyThrough } from '../edit'
import { safeColor } from './sanitize'

const rect = (id: string) => ({
  id,
  type: 'shape',
  shape: 'rect',
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  rotation: 0,
})

describe('sanitizeCanvas', () => {
  it("sanitizeCanvas keeps unknown fields, drops stray boards and decorations whose element fails the reader's check", () => {
    const flyThrough = sanitizeFlyThrough(
      {
        kind: 'canvas',
        future: { keep: 1 },
        boards: {
          a: { x: 10, y: 20, rotation: 400, scale: 50, fill: 'url(x)', later: true },
          gone: { x: 0, y: 0 },
          b: { x: 'no', y: 1 },
        },
        decorations: [
          { element: rect('d1'), lift: 5000, glow: 'kept' },
          { element: rect('d1') },
          { element: { id: 'bad', type: 'shape' } },
          { element: { ...rect('x'), id: undefined } },
          'junk',
        ],
        plane: 'red;}<',
        card: { fill: '#fff', radius: -4, shadow: 'yes', other: 2 },
        depth: { tilt: 99 },
        tiltAtRest: 'true',
      },
      [{ id: 'a' }, { id: 'b' }],
    )
    expect(flyThrough).toEqual({
      kind: 'canvas',
      future: { keep: 1 },
      boards: { a: { x: 10, y: 20, rotation: 180, scale: 20, later: true } },
      decorations: [{ element: rect('d1'), lift: 1000, glow: 'kept' }],
      card: { fill: '#fff', radius: 0, other: 2 },
      depth: { tilt: 20 },
    })
  })

  it('null card and depth stay null; a plain fly-through reads as written', () => {
    expect(
      sanitizeFlyThrough({ kind: 'canvas', card: null, depth: null, plane: '#123456' }),
    ).toEqual({
      kind: 'canvas',
      card: null,
      depth: null,
      plane: '#123456',
    })
  })

  it('pruning and rekeying carry the boards with their stops', () => {
    const flyThrough = sanitizeFlyThrough({
      kind: 'canvas',
      boards: { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } },
    })!
    pruneFlyThrough(flyThrough, [{ id: 'b' }])
    expect(flyThrough).toEqual({ kind: 'canvas', boards: { b: { x: 3, y: 4 } } })
    expect(rekeyFlyThrough(flyThrough, new Map([['b', 'B']]))).toEqual({
      kind: 'canvas',
      boards: { B: { x: 3, y: 4 } },
    })
  })

  it('safeColor takes a hex, rgb(), hsl() or named colour and nothing else', () => {
    for (const ok of [
      '#fff',
      '#12345678',
      'rgb(1, 2, 3)',
      'rgba(0 0 0 / 50%)',
      'hsl(120 50% 40%)',
      'Teal',
      'transparent',
    ])
      expect(safeColor(ok), ok).toBe(true)
    for (const bad of [
      'red" onload=x',
      "red' x",
      'red;}<',
      '<b>',
      'red>',
      'url(x)',
      'rgb(1,2,3)"',
      'rgb(1,2,3);x:y',
      'calc(1px)',
      'var(--x)',
      'expression(alert(1))',
      'notacolour',
      '',
      7,
    ])
      expect(safeColor(bad), String(bad)).toBe(false)
  })
})
