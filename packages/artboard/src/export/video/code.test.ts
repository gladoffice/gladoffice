// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 8, The video export: the code that runs is a clip on the page clock,
// the rest shows its poster. The runner is a fake here (the code page is the E2E's).
import { describe, expect, it, vi } from 'vitest'

const runner = vi.hoisted(() => ({
  times: [] as number[],
  closed: 0,
  /** the moments whose capture fails, as a script that throws or stops does */
  failAt: new Set<number>(),
  drawn: [] as (number | null | undefined)[],
}))
vi.mock('../../code/runner', () => ({
  startCode: () => ({
    capture: async (t: number) => {
      runner.times.push(t)
      if (runner.failAt.has(t)) throw new Error('The code stopped responding')
      return { width: 8, height: 8, t, close: () => {} }
    },
    close: () => runner.closed++,
  }),
}))
// the frame as the export would draw it: which moment of the code it shows, if any
vi.mock('./draw', async (actual) => ({
  ...(await actual<typeof import('./draw')>()),
  drawFrame: (
    _ctx: unknown,
    scene: { page: number }[],
    page: (i: number) => { clips?: Map<string, { t: number } | null> },
  ) => {
    const frame = page(scene[0]!.page).clips?.get('c')
    runner.drawn.push(frame === undefined ? undefined : frame === null ? null : frame.t)
  },
}))

import type {
  ArtboardDocument,
  CodeElement,
  ElementAnimation,
  GroupElement,
  ImageElement,
} from '../../types'
import { createDocument, createGroup, createPage } from '../../utils/factory'
import { createCode } from '../../code/model'
import { drawableDocument } from '../../media/unknown-appearance'
import { planVideo, videoAt } from './plan'
import { sampleAt } from './scene'
import { splitLayers } from './split'
import { openArtwork, type CapturedPage } from './layers'
import { codeToRun } from './code'
import { runFrames, type PageSource } from './run'

const POSTER = 'data:image/webp;base64,UklGRg=='

function videoOf(...elements: CodeElement[]): ArtboardDocument {
  const page = { ...createPage(), elements, advanceAfter: 2000 }
  return { ...createDocument({ width: 640, height: 360 }), kind: 'video', pages: [page] }
}

const code = (id: string, over: Partial<CodeElement> = {}): CodeElement => ({
  ...createCode({ width: 320, height: 180 }),
  id,
  ...over,
})

/** the page's layers with every code element running */
async function layersOf(doc: ArtboardDocument) {
  const { run, idle } = await codeToRun(doc, [0], () => true)
  const page = drawableDocument(doc, 'x', 'Code').pages[0]!
  const p = planVideo(doc, { pages: [0], perPage: 2000 }).pages[0]!
  const { meta } = splitLayers(
    page,
    640,
    360,
    p.timeline,
    p.clicks,
    true,
    true,
    true,
    [],
    new Set(),
    new Set(run.keys()),
  )
  return { run, idle, page, meta }
}

describe('code elements in the video export', () => {
  it('code that runs becomes a clip on the page clock', async () => {
    // it starts at 0.5 s, but draws the page's moment, as the video stage does
    const { run, idle, page, meta } = await layersOf(videoOf(code('c', { time: { start: 500 } })))
    expect([...run.keys()]).toEqual(['c'])
    expect(idle).toBe(false)
    // without a poster it stays the stand-in box, which a frame that fails still shows
    expect(page.elements[0]!.type).toBe('group')
    const layer = meta.layers.find((l) => l.media === 'c')!
    expect(layer).toMatchObject({ artwork: true, code: { alpha: 1 }, clock: 0 })

    const [clip] = await openArtwork(page, meta, 2, new Map(), run)
    expect(clip!.clip).toMatchObject({ id: 'c', loop: false, artwork: { duration: Infinity } })
    expect(clip!.size).toEqual({ width: 640, height: 360 })
    const frames = [await clip!.draw(1500), await clip!.draw(250)]
    expect(runner.times).toEqual([1.5, 0.25])
    expect(frames[0]!.rect).toEqual({ x: 0, y: 0, w: 320, h: 180 })
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    clip!.close!()
    expect(runner.closed).toBe(1)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
  })

  it("the last frame's code draws that frame's moment, not the page's end", async () => {
    const doc = videoOf(code('c'))
    const { meta } = await layersOf(doc)
    const plan = planVideo(doc, { pages: [0], perPage: 2000 })
    const frame = 1000 / 30
    const last = 2000 - frame
    const at = videoAt(plan, last, frame)
    expect(at.local).toBeGreaterThan(last)
    expect(at.own).toBe(last)
    const ops = sampleAt(plan, 0, { meta }, at.local, at.own).ops
    const layer = meta.layers.findIndex((l) => l.media === 'c')
    expect(ops.find((op) => op.layer === layer)!.clip).toBeCloseTo(last / 1000, 6)
  })

  it('a code frame keeps the opacity of the element and its groups', async () => {
    const doc = videoOf(code('c', { opacity: 0.5 }))
    doc.pages[0]!.elements = [
      createGroup({ id: 'g', opacity: 0.5, children: doc.pages[0]!.elements }),
    ]
    const { meta } = await layersOf(doc)
    // each once: the still picture has both, the live frame neither
    expect(meta.layers.find((l) => l.media === 'c')!.code).toEqual({ alpha: 0.25 })
    // also while they fade in: a step's opacity is a factor of theirs
    const group = doc.pages[0]!.elements[0] as GroupElement
    const animations = [
      { effect: 'fade', duration: 500, delay: 0, trigger: 'auto', order: 0 } as ElementAnimation,
    ]
    doc.pages[0]!.elements = [
      { ...group, animations, children: group.children.map((el) => ({ ...el, animations })) },
    ]
    const moving = (await layersOf(doc)).meta.layers.find((l) => l.media === 'c')!
    expect(moving.chain).toEqual(['g', 'c'])
    expect(moving.code).toEqual({ alpha: 0.25 })
  })

  it('code that does not run keeps its poster and is noted', async () => {
    const doc = videoOf(
      code('trusted', { poster: POSTER }),
      code('untrusted', { poster: POSTER }),
      // a script that does not follow the seek contract never runs, whoever trusts it
      code('old', { seek: undefined }),
    )
    const { run, idle } = await codeToRun(doc, [0], (el) => Promise.resolve(el.id !== 'untrusted'))
    expect([...run.keys()]).toEqual(['trusted'])
    expect(idle).toBe(true)
    // without a caller's say, no code runs
    expect((await codeToRun(doc, [0])).run.size).toBe(0)
    const [, untrusted, old] = drawableDocument(doc, 'x', 'Code').pages[0]!.elements
    expect((untrusted as ImageElement).src).toBe(POSTER)
    // no poster: the stand-in box
    expect(old!.type).toBe('group')
  })

  it('a frame whose capture fails shows the poster and is noted', async () => {
    const doc = videoOf(code('c', { poster: POSTER }))
    const { run, page, meta } = await layersOf(doc)
    const [clip] = await openArtwork(page, meta, 1, new Map(), run)
    const plan = planVideo(doc, { pages: [0], perPage: 2000 })
    const source: PageSource = {
      page: async () => ({ meta, layers: [], clips: [clip!.clip] }) as unknown as CapturedPage,
      sample: async () => null,
      artwork: (_i, _id, ms) => clip!.draw(ms),
      release() {},
    }
    const getContext = () => ({ filter: 'none' })
    const canvas = { width: 320, height: 180, getContext } as unknown as OffscreenCanvas
    const sink = {
      add: async () => {},
      finish: async () => ({ blob: new Blob(), ext: 'webm' }),
      cancel: async () => {},
    }
    const notes: string[] = []
    runner.failAt = new Set([0.5])
    runner.drawn = []
    try {
      await runFrames(
        { plan, fps: 4, width: 320, height: 180, placements: [] },
        source,
        canvas,
        sink,
        {
          onProgress() {},
          onNote: (n) => notes.push(n),
        },
      )
    } finally {
      runner.failAt = new Set()
      clip!.close!()
    }
    // the failed moment has no frame of its own (the poster in the page's picture shows), and
    // the next one is drawn again rather than the previous frame held
    expect(runner.drawn.slice(0, 4)).toEqual([0, 0.25, null, 0.75])
    expect(notes).toContain('code-not-run')
  })
})
