// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { SHAPES } from '@gladoffice/artboard/model'
import { validCustGeomPath } from '@gladoffice/pptx-engine/custgeom'
import { pathToCustGeom } from '../src/svg-path'

describe('SVG path to PowerPoint custom geometry', () => {
  it('scales the 0–100 viewBox to the shape and writes absolute commands', () => {
    const geom = pathToCustGeom('M0,0H100V100H0Z', 2000, 1000)
    expect(geom.cmds).toEqual([
      { op: 'M', pts: [0, 0] },
      { op: 'L', pts: [2000, 0] },
      { op: 'L', pts: [2000, 1000] },
      { op: 'L', pts: [0, 1000] },
      { op: 'Z', pts: [] },
    ])
    expect(geom).toMatchObject({ w: 2000, h: 1000 })
  })

  it('reads relative, smooth and quadratic commands', () => {
    const geom = pathToCustGeom('m10 10 l10 0 q5 5 10 0 t10 0 c 0 5 5 5 5 0 s 5 -5 5 0z', 100, 100)
    expect(geom.cmds.map((c) => c.op)).toEqual(['M', 'L', 'Q', 'Q', 'C', 'C', 'Z'])
    // the smooth curve reflects the previous control point
    expect(geom.cmds[3]!.pts).toEqual([35, 5, 40, 10])
    expect(geom.cmds.at(-2)!.pts.slice(-2)).toEqual([50, 10])
  })

  it('turns arcs into cubic curves that end where the arc ends', () => {
    const geom = pathToCustGeom('M50,0 A50,50 0 1,1 49.99,0Z', 100, 100)
    expect(geom.cmds.every((c) => c.op !== ('A' as never))).toBe(true)
    const curves = geom.cmds.filter((c) => c.op === 'C')
    expect(curves.length).toBeGreaterThanOrEqual(4)
    const end = curves.at(-1)!.pts.slice(-2)
    expect(end[0]).toBeCloseTo(49.99, 1)
    expect(end[1]).toBeCloseTo(0, 1)
  })

  it('every library shape becomes valid custom geometry', () => {
    for (const shape of SHAPES) {
      const path = shape.pathFor?.(300, 200) ?? shape.path
      expect(validCustGeomPath(pathToCustGeom(path, 300 * 6350, 200 * 6350)), shape.id).toBe(true)
    }
  })
})
