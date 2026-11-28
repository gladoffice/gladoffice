// SPDX-License-Identifier: Apache-2.0
// A canvas board's shape (docs/spec/slides-stage.md, 10.1, Board shapes).
import { describe, expect, it } from 'vitest'
import type { CanvasStage } from '../../types-stage'
import { stageTrack } from '../track'
import { canvasExtent, canvasNodes, canvasStillSvg } from './paint'

const FRAME = { width: 1920, height: 1080 }
const STOPS = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }))

describe('board shapes', () => {
  it("a board's shape overrides the card: rounded, rect, circle through the frame's corners and none", async () => {
    const stage: CanvasStage = {
      kind: 'canvas',
      boards: {
        b: { x: 960, y: 2000, shape: 'rect' },
        c: { x: 960, y: 4000, shape: 'circle', scale: 0.5 },
        d: { x: 960, y: 6000, shape: 'none' },
        e: { x: 960, y: 8000, shape: 'hexagon' },
      },
    }
    const track = stageTrack(stage, STOPS, FRAME)
    const cards = canvasNodes(stage, track).map((n) => n.card!)
    const byIndex = new Map(cards.map((c) => [c.index, c]))
    expect(byIndex.get(0)).toMatchObject({ shape: 'rounded', radius: 24 })
    expect(byIndex.get(1)).toMatchObject({ shape: 'rect', radius: 0 })
    const diagonal = Math.hypot(1920, 1080) * 0.5
    expect(byIndex.get(2)).toMatchObject({ shape: 'circle', radius: diagonal / 2 })
    const circle = canvasNodes(stage, track).find((n) => n.card?.index === 2)!
    expect([circle.width, circle.height]).toEqual([diagonal, diagonal])
    expect(byIndex.has(3)).toBe(false)
    // an unknown name draws rounded
    expect(byIndex.get(4)?.shape).toBe('rounded')
    // the map and the extent still see the board without a card
    expect(canvasNodes(stage, track, { every: true }).some((n) => n.card?.index === 3)).toBe(true)
    expect(canvasExtent(stage, track)!.y + canvasExtent(stage, track)!.h).toBeGreaterThan(8000)
    // `card: null` hides the boards that set no shape, not those that do
    const bare = canvasNodes({ ...stage, card: null }, track).map((n) => n.card!.index)
    expect(bare.sort()).toEqual([1, 2, 4])
    // a camera stop (11.2) draws as a board of shape none, whatever shape it names
    const framed: CanvasStage = {
      ...stage,
      stops: { e: { camera: true } },
      boards: { ...stage.boards, e: { x: 960, y: 8000, shape: 'circle' } },
    }
    const ftrack = stageTrack(framed, STOPS, FRAME)
    expect(canvasNodes(framed, ftrack, { every: true }).some((n) => n.card?.index === 4)).toBe(
      false,
    )
    expect(
      canvasNodes(framed, ftrack, { cameras: true }).find((n) => n.card?.index === 4)?.card,
    ).toMatchObject({ shape: 'none', camera: true })
    // the still draws the circle as a round card
    const svg = await canvasStillSvg(stage, track, 2, FRAME, true)
    expect(svg).toContain(`rx="${Math.round((diagonal / 2) * 100) / 100}"`)
  })
})
