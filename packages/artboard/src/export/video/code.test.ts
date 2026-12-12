// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 8, The video export: the code that runs is a clip on the page clock,
// the rest shows its poster. The runner is a fake here (the code page is the E2E's).
import { describe, expect, it, vi } from 'vitest'

const runner = vi.hoisted(() => ({ times: [] as number[], closed: 0, bitmaps: 0 }))
vi.mock('../../code/runner', () => ({
  startCode: () => ({
    capture: async (t: number) => {
      runner.times.push(t)
      return { width: 8, height: 8, close: () => runner.bitmaps++ }
    },
    close: () => runner.closed++,
  }),
}))

import type { ArtboardDocument, CodeElement, ImageElement } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { createCode } from '../../code/model'
import { drawableDocument } from '../../media/unknown-appearance'
import { planVideo } from './plan'
import { splitLayers } from './split'
import { openArtwork } from './layers'
import { codeToRun } from './code'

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

describe('code elements in the video export', () => {
  it('code that runs becomes a clip on the page clock', async () => {
    // it starts at 0.5 s, but draws the page's moment, as the video stage does
    const doc = videoOf(code('c', { time: { start: 500 } }))
    const { run, idle } = await codeToRun(doc, [0], () => true)
    expect([...run.keys()]).toEqual(['c'])
    expect(idle).toBe(false)
    const shown = drawableDocument(doc, 'x', 'Code', new Set(run.keys()))
    const page = shown.pages[0]!
    expect(page.elements[0]!.type).toBe('image')
    const p = planVideo(shown, { pages: [0], perPage: 2000 }).pages[0]!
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
    const layer = meta.layers.find((l) => l.media === 'c')!
    expect(layer).toMatchObject({ artwork: true, code: true, clock: 0 })

    const [clip] = await openArtwork(page, meta, 2, new Map(), run)
    expect(clip!.clip).toMatchObject({ id: 'c', loop: false, artwork: { duration: Infinity } })
    await clip!.draw(1500)
    await clip!.draw(250)
    expect(runner.times).toEqual([1.5, 0.25])
    // every capture is let go once painted
    expect(runner.bitmaps).toBe(2)
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
    clip!.close!()
    expect(runner.closed).toBe(1)
    expect(document.querySelectorAll('iframe')).toHaveLength(0)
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
    const [, untrusted, old] = drawableDocument(doc, 'x', 'Code', new Set(run.keys())).pages[0]!
      .elements
    expect((untrusted as ImageElement).src).toBe(POSTER)
    // no poster: the stand-in box
    expect(old!.type).toBe('group')
  })
})
