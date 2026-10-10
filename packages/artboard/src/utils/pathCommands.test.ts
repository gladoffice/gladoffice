// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { absoluteCommands, commandsPath, moveVertex, pathVertices } from './pathCommands'

describe('Edit Points', () => {
  it('reads relative commands and arcs as absolute ones', () => {
    const cmds = absoluteCommands('M10 10h80v80H10z')
    expect(commandsPath(cmds)).toBe('M10 10L90 10L90 90L10 90Z')
    const arc = absoluteCommands('M0 50A50 50 0 0 1 100 50')
    expect(arc.every((c) => c.op === 'M' || c.op === 'C')).toBe(true)
    expect(arc.at(-1)!.pts.slice(-2)).toEqual([100, 50])
  })

  it('edit points moves a vertex with its curve handles', () => {
    const cmds = absoluteCommands('M0 0L50 0C60 0 70 10 80 20C90 30 100 40 100 100Z')
    expect(pathVertices(cmds).map((v) => [v.x, v.y])).toEqual([
      [0, 0],
      [50, 0],
      [80, 20],
      [100, 100],
    ])
    const moved = moveVertex(cmds, 2, 85, 25)
    // the curve's own second handle and the next curve's first handle follow it
    expect(moved[2]!.pts).toEqual([60, 0, 75, 15, 85, 25])
    expect(moved[3]!.pts).toEqual([95, 35, 100, 40, 100, 100])
    expect(cmds[2]!.pts).toEqual([60, 0, 70, 10, 80, 20])
  })

  it("a closed outline's start and end move together", () => {
    const cmds = absoluteCommands('M0 0L100 0L100 100L0 0Z')
    const moved = moveVertex(cmds, 0, 10, 5)
    expect(commandsPath(moved)).toBe('M10 5L100 0L100 100L10 5Z')
  })
})
