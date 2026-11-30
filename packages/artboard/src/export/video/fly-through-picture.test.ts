// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fly-through's picture in a video export (docs/spec/fly-through.md, 5 and 11.4): a move's
// still drawn moving, a rest frame's with the boards in view.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { videoFlyThrough } from './fly-through-frames'

const drawStill = vi.fn(async (..._args: unknown[]) => 'data:still')
vi.mock('../../fly-through/still', () => ({ drawStill }))

const { flyThroughStillUrl, restShot } = await import('./fly-through-picture')

/** a canvas video of three scenes; the second a camera stop */
function canvasVideo(): ArtboardDocument {
  const doc: ArtboardDocument = {
    ...createDocument({ width: 1920, height: 1080 }),
    kind: 'video',
    pages: [0, 1, 2].map(() => ({ ...createPage(), elements: [createShape({ x: 100, y: 100 })] })),
  }
  doc.flyThrough = { kind: 'canvas', stops: { [doc.pages[1]!.id]: { camera: true } } }
  return doc
}

describe("the fly-through's picture in a video export", () => {
  beforeEach(() => drawStill.mockClear())

  it('a rest frame pictures the boards in view as the stills do; a move frame does not', async () => {
    const doc = canvasVideo()
    const vs = videoFlyThrough(doc)!
    const shot = restShot(doc, vs, 1)!
    expect(shot.t).toBe(1)
    expect(shot.flyThrough).toBe(vs.flyThrough)
    expect(shot.faces).toBeTypeOf('function')
    expect(restShot(doc, vs, 0.5)).toBeUndefined()

    expect(await flyThroughStillUrl(vs, 1, { doc })).toBe('data:still')
    expect(drawStill).toHaveBeenCalledWith(shot, { width: 1920, height: 1080 }, vs.track, undefined)
  })

  it('a move frame draws the still moving the way the move goes', async () => {
    const doc = canvasVideo()
    const vs = videoFlyThrough(doc)!
    expect(await flyThroughStillUrl(vs, 0.5, { doc, moving: -1 })).toBe('data:still')
    // no faces in a move: the world and its foreground at t, drawn moving
    expect(drawStill).toHaveBeenCalledWith(
      { flyThrough: vs.flyThrough, stops: vs.track.stops, t: 0.5, mode: 'still' },
      { width: 1920, height: 1080 },
      vs.track,
      -1,
    )
  })
})
