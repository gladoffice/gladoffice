// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { ADJUSTABLE, adjustableFor, adjustmentsOf } from './adjust'
import { shapeGeometry } from './shapes'

describe('adjustment handles', () => {
  it("a rounded rectangle's corner follows PowerPoint's adj (share of the short side)", () => {
    const def = ADJUSTABLE['rounded-rect']!
    // 400 × 200, adj 25000: radius 50 px = 12.5 % of the width, 25 % of the height
    expect(def.path({ adj: 25000 }, 400, 200)).toMatch(/^M12\.5 0H87\.5A12\.5 25 /)
    expect(def.handles({ adj: 25000 }, 400, 200)).toEqual([{ name: 'adj', x: 12.5, y: 0 }])
    // dragging the handle to x = 100 px sets the radius to half the short side (the most)
    expect(def.set!('adj', 100, 0, 400, 200)).toBe(50000)
    expect(def.set!('adj', -5, 0, 400, 200)).toBe(0)
  })

  it("a right arrow's shaft and head have their own handles", () => {
    const def = ADJUSTABLE['arrow-right']!
    const [shaft, head] = def.handles({ adj1: 50000, adj2: 50000 }, 400, 200)
    expect(shaft).toEqual({ name: 'adj1', x: 0, y: 25 })
    expect(head).toEqual({ name: 'adj2', x: 75, y: 0 })
    expect(def.set!('adj1', 0, 0, 400, 200)).toBe(100000)
    expect(def.set!('adj2', 200, 0, 400, 200)).toBe(100000)
  })

  it('a shape draws from its adjustments once it has them, from the library before', () => {
    const base = { shapeId: 'triangle', width: 200, height: 100 }
    expect(shapeGeometry(base).d).toBe('M50,0L100,100H0Z')
    expect(shapeGeometry({ ...base, adjust: { adj: 0 } }).d).toBe('M0 100L0 0L100 100Z')
  })

  it('maps PowerPoint presets to the library shapes that have handles', () => {
    expect(adjustableFor('roundRect')).toBe('rounded-rect')
    expect(adjustableFor('donut')).toBe('ring')
    expect(adjustableFor('star5')).toBe('prst:star5')
    expect(adjustableFor('flowChartProcess')).toBeUndefined()
    expect(adjustmentsOf('triangle', { adj: 10000 })).toEqual({ adj: 10000 })
    expect(adjustmentsOf('rect', undefined)).toBeNull()
  })
})
