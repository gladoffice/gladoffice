// SPDX-License-Identifier: Apache-2.0
// Captions in the video export (docs/spec/video.md, 10): the spans on the export's clock
// and the frame loop drawing the caption over each frame, transitions included.
import { describe, expect, it, vi } from 'vitest'

const drawn = vi.hoisted(() => ({ calls: [] as string[] }))
vi.mock('./draw', () => ({
  drawFrame: (_ctx: unknown, scene: { page: number }[]) => {
    drawn.calls.push(`frame:${scene.map((s) => s.page).join('+')}`)
  },
}))

import type { ArtboardDocument, Page } from '../../types'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { planVideo } from './plan'
import { splitLayers } from './split'
import { runFrames, type PageSource } from './run'
import type { CapturedPage } from './layers'
import type { Picture } from './draw'
import { captionPage, captionSpans } from './captions'

const scene = (extra: Partial<Page> = {}): Page => ({
  ...createPage(),
  elements: [createShape()],
  advanceAfter: 1000,
  ...extra,
})

function video(): ArtboardDocument {
  return {
    ...createDocument({ width: 640, height: 360 }),
    kind: 'video',
    pages: [
      scene(),
      scene({ hidden: true }),
      scene({ transition: { effect: 'fade', duration: 400 } }),
    ],
    captions: {
      cues: [
        { id: 'a', start: 200, end: 600, text: 'First' },
        { id: 'b', start: 800, end: 1500, text: 'Across the cut' },
        { id: 'blank', start: 1600, end: 1800, text: '  ' },
      ],
    },
  }
}

describe('captions in the video export', () => {
  it('cues are placed on the scenes the export plays', () => {
    const doc = video()
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 1000 })
    // the hidden scene is not on the video's clock: the third scene starts at 1000
    expect(captionSpans(doc, plan)).toEqual([
      { start: 200, end: 600, cue: 0 },
      { start: 800, end: 1000, cue: 1 },
      { start: 1000, end: 1500, cue: 1 },
    ])
    // the third scene alone: its part of the cue, on the export's own clock
    const alone = planVideo(doc, { pages: [2], perPage: 1000 })
    expect(captionSpans(doc, alone)).toEqual([{ start: 0, end: 500, cue: 1 }])
    // other kinds have no captions
    expect(captionSpans({ ...doc, kind: 'design' }, plan)).toEqual([])
    expect(captionPage(doc, 300)!.elements[0]).toMatchObject({ type: 'text', text: 'First' })
    expect(captionPage(doc, 700)).toBeNull()
  })

  it("the caption at a time is drawn over the scene and its transition in the export's frame", async () => {
    const doc = video()
    const plan = planVideo(doc, { pages: [0, 2], perPage: 1000 })
    const spans = captionSpans(doc, plan)
    const canvas = {
      width: 64,
      height: 36,
      getContext: () => ({
        save() {},
        restore() {},
        setTransform() {},
        drawImage: (image: { cue: number }) => drawn.calls.push(`caption:${image.cue}`),
      }),
    } as unknown as OffscreenCanvas
    const asked: number[] = []
    const source: PageSource = {
      async page(i) {
        const p = plan.pages[i]!
        const page = doc.pages[p.index]!
        const { meta } = splitLayers(page, 640, 360, p.timeline, p.clicks)
        return { meta, layers: [], clips: [] } as unknown as CapturedPage
      },
      async sample() {
        return null
      },
      release() {},
      async caption(cue) {
        asked.push(cue)
        return {
          image: { cue } as unknown as CanvasImageSource,
          rect: { x: 0, y: 0, w: 64, h: 36 },
        } satisfies Picture
      },
    }
    drawn.calls = []
    await runFrames(
      { plan, fps: 10, width: 64, height: 36, placements: [], texts: [[], []], captions: spans },
      source,
      canvas,
      {
        add: async () => {},
        finish: async () => ({ blob: new Blob(), ext: 'webm' }),
        cancel: async () => {},
      },
      { onProgress() {} },
    )
    // frames every 100 ms: the caption over the frames it shows in, after the scene is drawn
    const frames = drawn.calls.join(' ').split(/ (?=frame:)/)
    expect(frames).toHaveLength(20)
    const shows = frames.map((f) => (f.includes('caption:') ? f.split(' caption:')[1] : '-'))
    expect(shows).toEqual([
      '-',
      '-',
      '0',
      '0',
      '0',
      '0',
      '-',
      '-',
      '1',
      '1',
      // the second scene comes in with its transition, both scenes drawn under the caption
      '1',
      '1',
      '1',
      '1',
      '1',
      '-',
      '-',
      '-',
      '-',
      '-',
    ])
    expect(frames[10]).toBe('frame:0+1 caption:1')
    // each cue pictured once
    expect(asked).toEqual([0, 1])
  })
})
