// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A deck's stage in a show (docs/spec/slides-stage.md, 2.4), with the placeholder kind.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createText } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { loadStageKind } from '../../stage/load'
import StageShow from './StageShow.svelte'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [0, 1, 2].map((i) => ({
    ...createPage(),
    elements: [createText({ text: `Slide ${i + 1}` })],
  }))
  const stops = Object.fromEntries(doc.pages.map((p) => [p.id, { duration: 300 }]))
  doc.stage = { kind: 'strip', theme: 'meadow', stops }
  return doc
}

async function shown(doc: ArtboardDocument, reduced = false) {
  const kind = await loadStageKind('strip')
  const draw = vi.fn()
  vi.spyOn(kind, 'mount').mockImplementation(() => ({
    ready: Promise.resolve(),
    draw,
    resize() {},
    update() {},
    destroy() {},
  }))
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(StageShow, { target, props: { doc, index: 0, scale: 0.5, reduced } })
  const show = app as unknown as { move(from: number, to: number): Promise<void> }
  flushSync()
  // the layer mounts once its kind has loaded
  await vi.waitFor(() => expect(draw).toHaveBeenCalledWith(0))
  return { target, show, draw, app }
}

describe('the stage in a show', () => {
  it('the stage move replaces the slide transition: the planes show both slides, then the layer rests at the next stop', async () => {
    const { target, show, draw, app } = await shown(deck())
    const moving = show.move(0, 1)
    flushSync()
    // mid-move: the stops' contents laid out by the kind's planes over the stage
    await vi.waitFor(() =>
      expect(target.querySelectorAll('[data-stage-plane]').length).toBeGreaterThan(0),
    )
    await moving
    flushSync()
    expect(target.querySelector('[data-stage-plane]')).toBeNull()
    const ts = draw.mock.calls.map((c) => c[0] as number)
    expect(ts.some((t) => t > 0 && t < 1)).toBe(true)
    expect(ts.at(-1)).toBe(1)
    void unmount(app)
  })

  it('reduced motion cuts: no planes, the layer at the arriving stop at once', async () => {
    const { target, show, draw, app } = await shown(deck(), true)
    await show.move(0, 2)
    flushSync()
    expect(target.querySelector('[data-stage-plane]')).toBeNull()
    expect(draw.mock.calls.map((c) => c[0])).not.toContainEqual(expect.closeTo(1, 0))
    // drawn at rest at the arriving stop, never as moving (the backdrop's `moving` flag)
    expect(draw).toHaveBeenLastCalledWith(2, false)
    expect(draw.mock.calls.some((c) => c[1] === true)).toBe(false)
    void unmount(app)
  })
})
