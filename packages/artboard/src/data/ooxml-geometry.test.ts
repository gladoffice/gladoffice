// SPDX-License-Identifier: Apache-2.0
// DrawingML preset geometry (docs/spec/parity/slides-replacement.md, row 83).
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { ADJUSTABLE } from './adjust'
import {
  presetDrawing,
  presetGuides,
  presetHandles,
  presetMove,
  presetPolylines,
  type PresetDef,
} from './ooxml-geometry'
import { OOXML_SHAPES } from './ooxml-shapes'
import { SHAPES, SHAPE_GROUPS, shapeById, shapeForPreset, shapeGeometry } from './shapes'

const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) < eps

describe('preset formulas', () => {
  it('evaluates every ECMA-376 guide operator', () => {
    const def: PresetDef = {
      av: { adj: 30000 },
      gd: [
        'a=*/ w adj 100000',
        'b2=+- 10 5 3',
        'c=+/ 10 6 4',
        'd=?: -1 7 9',
        'e=abs -4',
        'f=at2 1 1',
        'g=cat2 10 3 4',
        'k=cos 10 cd2',
        'm=max 3 8',
        'n=min 3 8',
        'o=mod 3 4 12',
        'p=pin 0 adj 20000',
        'q=sat2 10 3 4',
        's=sin 10 cd4',
        'u=sqrt 16',
        'v=tan 10 2700000',
        'x=val ss',
      ].join(';'),
      path: [],
    }
    const g = presetGuides(def, 200, 100)
    const got = (k: string) => g.get(k)!
    expect(got('a')).toBe(60)
    expect(got('b2')).toBe(12)
    expect(got('c')).toBe(4)
    expect(got('d')).toBe(9)
    expect(got('e')).toBe(4)
    expect(got('f')).toBeCloseTo(2700000)
    expect(got('g')).toBeCloseTo(6)
    expect(got('k')).toBeCloseTo(-10)
    expect([got('m'), got('n'), got('o'), got('p')]).toEqual([8, 3, 13, 20000])
    expect(got('q')).toBeCloseTo(8)
    expect(got('s')).toBeCloseTo(10)
    expect(got('u')).toBe(4)
    expect(got('v')).toBeCloseTo(10)
    expect(got('x')).toBe(100)
    // the shape's own adjustment replaces the default
    expect(presetGuides(def, 200, 100, { adj: 10000 }).get('a')).toBe(20)
  })

  it('arcs turn true angles into points on the ellipse: a pie ends where its guides say', () => {
    const pie = OOXML_SHAPES.pie!
    const adjust = { adj1: 1800000, adj2: 9000000 }
    const g = presetGuides(pie, 300, 100, adjust)
    const [ring] = presetPolylines(pie, 300, 100, adjust)
    const end = ring!.at(-2)!
    expect(near(end[0], g.get('x2')!, 0.05) && near(end[1], g.get('y2')!, 0.05)).toBe(true)
  })

  it('scales a path drawn in its own coordinate space to the box', () => {
    const [card] = presetPolylines(OOXML_SHAPES.flowChartPunchedCard!, 100, 50)
    expect(card).toEqual([
      [0, 10],
      [20, 0],
      [100, 0],
      [100, 50],
      [0, 50],
    ])
  })

  it('keeps outline-only lines and shaded parts apart from the fill', () => {
    const cube = presetDrawing(OOXML_SHAPES.cube!, 100, 100)
    expect(cube.line).toBeDefined()
    expect(cube.shades?.map((s) => s.shade)).toEqual(['darkenLess', 'lightenLess'])
    const bracket = presetDrawing(OOXML_SHAPES.leftBracket!, 20, 100)
    // the line is open: it never closes back
    expect(bracket.line).not.toMatch(/Z/)
    expect(presetDrawing(OOXML_SHAPES.star5!, 100, 100).line).toBeUndefined()
  })
})

describe('preset handles', () => {
  it('a cube’s handle sets its depth along its axis', () => {
    const cube = OOXML_SHAPES.cube!
    const [handle] = presetHandles(cube, 200, 200)
    expect(handle).toMatchObject({ refs: ['adj'], x: 0, y: 50 })
    expect(presetMove(cube, 0, 0, 80, 200, 200).adj).toBeCloseTo(40000, -2)
    // its limits hold
    expect(presetMove(cube, 0, 0, 500, 200, 200).adj).toBe(100000)
  })

  it('a block arc’s polar handle sets its angle and its thickness', () => {
    const arc = OOXML_SHAPES.blockArc!
    const handles = presetHandles(arc, 200, 200)
    expect(handles.map((h) => h.refs)).toEqual([['adj1'], ['adj3', 'adj2']])
    // straight below the centre, 60 px out: 90°, and a band 40 px thick
    const moved = presetMove(arc, 1, 100, 160, 200, 200)
    expect(moved.adj2).toBeCloseTo(5400000, -4)
    expect(moved.adj3).toBeCloseTo(20000, -2)
  })

  it('every preset with adjustments has its handles in the editor', () => {
    const def = ADJUSTABLE['prst:cube']!
    expect(def.preset).toBe('cube')
    expect(def.handles(def.defaults, 200, 200)).toEqual([{ name: 'adj', x: 0, y: 25 }])
    expect(def.move!('adj', 0, 100, 200, 200, def.defaults).adj).toBeCloseTo(50000, -2)
  })
})

describe('the PowerPoint shape gallery', () => {
  it('has a library shape for every OOXML preset shape', () => {
    const missing = Object.keys(OOXML_SHAPES).filter((p) => !shapeForPreset(p))
    expect(missing).toEqual([])
  })

  it('groups as PowerPoint does, with a name in the English strings for each shape', () => {
    const offered = SHAPES.filter((s) => !s.hidden)
    for (const group of SHAPE_GROUPS) {
      expect(offered.some((s) => s.group === group.id)).toBe(true)
      expect(en).toHaveProperty([group.label])
    }
    expect(new Set(SHAPES.map((s) => s.id)).size).toBe(SHAPES.length)
    expect(SHAPES.filter((s) => !(s.name in en)).map((s) => s.name)).toEqual([])
    const count = (g: string) => offered.filter((s) => s.group === g).length
    expect([
      count('rectangles'),
      count('basic'),
      count('block-arrows'),
      count('equation'),
      count('flowchart'),
      count('stars-banners'),
      count('callouts'),
      count('action-buttons'),
    ]).toEqual([9, 41, 28, 6, 28, 20, 16, 12])
  })

  it('draws a preset at the element’s size, with its adjustments', () => {
    const el = { shapeId: 'prst:cube', width: 400, height: 100 }
    expect(shapeById('prst:cube').preset).toBe('cube')
    expect(shapeGeometry(el).d).toBe(presetDrawing(OOXML_SHAPES.cube!, 400, 100).d)
    expect(shapeGeometry({ ...el, adjust: { adj: 50000 } }).d).not.toBe(shapeGeometry(el).d)
  })
})
