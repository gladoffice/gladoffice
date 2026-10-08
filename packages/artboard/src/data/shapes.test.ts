// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { capsule, SHAPES, shapeById } from './shapes'

describe('shape geometry', () => {
  it('pill keeps circular ends when stretched', () => {
    const pill = shapeById('pill')
    expect(pill.pathFor).toBe(capsule)
    // 200×100 px: end-cap radius = 50 px = 25 x-units / 50 y-units
    expect(capsule(200, 100)).toBe('M25,0H75A25,50 0 0,1 75,100H25A25,50 0 0,1 25,0Z')
    // tall boxes cap top and bottom instead
    expect(capsule(100, 400)).toBe('M0,12.5A50,12.5 0 0,1 100,12.5V87.5A50,12.5 0 0,1 0,87.5Z')
    // a square pill is a circle
    expect(capsule(80, 80)).toBe('M50,0H50A50,50 0 0,1 50,100H50A50,50 0 0,1 50,0Z')
  })

  it('flower petals are circles centered around the middle of the box', () => {
    // flower-5: top petal centered at (50, 22) with radius 22
    expect(
      shapeById('flower-5').path.startsWith('M28,22 A22,22 0 1,0 72,22 A22,22 0 1,0 28,22Z'),
    ).toBe(true)
    // flower-8: top petal centered at (50, 18) with radius 18
    expect(
      shapeById('flower-8').path.startsWith('M32,18 A18,18 0 1,0 68,18 A18,18 0 1,0 32,18Z'),
    ).toBe(true)
  })
})

/** every elliptical arc must be drawable as written: a radius shorter than half the chord is
 * silently enlarged by the browser, which can collapse a shape (the old crescent drew nothing) */
describe('shape arcs', () => {
  const ARITY: Record<string, number> = {
    m: 2,
    l: 2,
    t: 2,
    h: 1,
    v: 1,
    c: 6,
    s: 4,
    q: 4,
    a: 7,
    z: 0,
  }
  function tooShortArcs(d: string): string[] {
    const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []
    const bad: string[] = []
    let x = 0
    let y = 0
    let sx = 0
    let sy = 0
    let i = 0
    let cmd = ''
    while (i < tokens.length) {
      if (/^[a-zA-Z]$/.test(tokens[i])) cmd = tokens[i++]
      const lower = cmd.toLowerCase()
      const rel = cmd === lower
      if (lower === 'z') {
        x = sx
        y = sy
        continue
      }
      const n = tokens.slice(i, i + ARITY[lower]).map(Number)
      i += ARITY[lower]
      const ox = rel ? x : 0
      const oy = rel ? y : 0
      if (lower === 'h') x = ox + n[0]
      else if (lower === 'v') y = oy + n[0]
      else {
        const nx = ox + n[n.length - 2]
        const ny = oy + n[n.length - 1]
        if (lower === 'a') {
          const half = Math.hypot(nx - x, ny - y) / 2
          // allow rounding slack (a semicircle written with r = chord/2 is fine)
          if (Math.min(n[0], n[1]) < half * 0.98) bad.push(`A${n.join(',')} from ${x},${y}`)
        }
        x = nx
        y = ny
        if (lower === 'm') {
          sx = x
          sy = y
          cmd = rel ? 'l' : 'L'
        }
      }
    }
    return bad
  }

  it('no arc radius is shorter than half its chord', () => {
    const broken = SHAPES.flatMap((s) => tooShortArcs(s.path).map((a) => `${s.id}: ${a}`))
    expect(broken).toEqual([])
  })
})
