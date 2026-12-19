// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { describe, expect, it } from 'vitest'
import { roundedRectRadius } from './adjust'
import { capsule, SHAPES, shapeById, shapeGeometry } from './shapes'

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

describe('rounded corners stay circular', () => {
  /** every elliptical arc's radii in px at width × height: [rx, ry] pairs */
  const arcs = (d: string, w: number, h: number) =>
    [...d.matchAll(/A\s*([\d.]+)[ ,]([\d.]+)/g)].map((m) => [
      Math.round((Number(m[1]) * w) / 100),
      Math.round((Number(m[2]) * h) / 100),
    ])
  /** every quadratic corner's run in px: [dx, dy] from its start to its end, absolute */
  const corners = (d: string, w: number, h: number) => {
    const pts = [...d.matchAll(/([MHVLQ])([-\d.]+)(?:,([-\d.]+))?(?: ([-\d.]+),([-\d.]+))?/g)]
    const out: number[][] = []
    let x = 0
    let y = 0
    for (const m of pts) {
      const [, op, a, b, c, e] = m
      if (op === 'M' || op === 'L') [x, y] = [Number(a), Number(b)]
      else if (op === 'H') x = Number(a)
      else if (op === 'V') y = Number(a)
      else if (op === 'Q') {
        out.push([
          Math.round((Math.abs(Number(c) - x) * w) / 100),
          Math.round((Math.abs(Number(e) - y) * h) / 100),
        ])
        ;[x, y] = [Number(c), Number(e)]
      }
    }
    return out
  }
  const geometry = (shapeId: string, width: number, height: number) =>
    shapeGeometry({ shapeId, width, height }).d

  it('a plain rounded rectangle draws circular corners at 12 % of the shorter side', () => {
    expect(arcs(geometry('rounded-rect', 600, 100), 600, 100)).toEqual(Array(4).fill([12, 12]))
    expect(arcs(geometry('rounded-rect', 100, 600), 100, 600)).toEqual(Array(4).fill([12, 12]))
    expect(arcs(geometry('rounded-rect', 200, 200), 200, 200)).toEqual(Array(4).fill([24, 24]))
    expect(geometry('rounded-rect', 600, 100)).toBe(
      'M2 0H98A2 12 0 0 1 100 12V88A2 12 0 0 1 98 100H2A2 12 0 0 1 0 88V12A2 12 0 0 1 2 0Z',
    )
    expect(roundedRectRadius(600, 100)).toBe(12)
    expect(roundedRectRadius(100, 600)).toBe(12)
    expect(roundedRectRadius(200, 200)).toBe(24)
    // with yellow-handle values it is PowerPoint's adj
    expect(roundedRectRadius(600, 100, { adjust: { adj: 50000 } })).toBe(50)
    expect(roundedRectRadius(600, 100, { adjust: { adj: 90000 } })).toBe(50)
  })

  it('rounded corners stay circular after a resize', () => {
    const el = { shapeId: 'rounded-rect', width: 300, height: 300 }
    expect(arcs(shapeGeometry(el).d, 300, 300)[0]).toEqual([36, 36])
    el.width = 900
    expect(arcs(shapeGeometry(el).d, 900, 300)[0]).toEqual([36, 36])
    el.height = 60
    expect(arcs(shapeGeometry(el).d, 900, 60)[0]).toEqual([7, 7])
  })

  it('bubble, ticket and bookmark corners stay circular', () => {
    // a square box draws the library's own outline
    for (const id of ['speech-bubble', 'ticket', 'bookmark'])
      expect(geometry(id, 100, 100)).toBe(shapeById(id).path)
    // wide and tall: every corner as wide as it is high
    for (const [w, h] of [
      [600, 100],
      [100, 600],
    ] as const) {
      for (const id of ['speech-bubble', 'ticket', 'bookmark']) {
        const d = geometry(id, w, h)
        for (const [dx, dy] of corners(d, w, h)) expect(dx).toBe(dy)
      }
      for (const [rx, ry] of arcs(geometry('ticket', w, h), w, h)) expect(rx).toBe(ry)
    }
    expect(corners(geometry('speech-bubble', 600, 100), 600, 100)[0]).toEqual([14, 14])
  })
})
