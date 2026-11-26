// SPDX-License-Identifier: Apache-2.0
// A deck with a stage as PowerPoint (docs/spec/slides-stage.md, 5), with a test kind.
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createPage } from '../utils/factory'
import type { ArtboardDocument } from '../types'
import * as models from './model/pptx'
import { withStagePptx } from './pptx'

// a test kind with a fixed still: the real kinds draw with a canvas (a road) or as SVG (a
// strip); the exports' handling of each still's type is what these tests check
const testKind = vi.hoisted(() => ({ still: '' }))
vi.mock('./load', async () => {
  const { placeholderKind } = await import('./placeholder')
  return {
    loadStageKind: async () => ({
      ...placeholderKind,
      still: async () =>
        testKind.still ||
        (await placeholderKind.still({} as never, {} as never, 0, { width: 1, height: 1 })),
    }),
  }
})

function deck(kind: 'strip' | 'road'): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage(), createPage()]
  doc.pages[0]!.transition = { effect: 'fade', duration: 500 }
  doc.stage = { kind, theme: 'x', stops: { [doc.pages[2]!.id]: { duration: 2200 } } }
  return doc
}

describe('the stage in PowerPoint', () => {
  it("a deck with a stage exports to pptx with each stop's still as the slide background and its transition", async () => {
    const strip = await withStagePptx(deck('strip'))
    expect(strip.stage).toBeUndefined()
    for (const page of strip.pages)
      expect(page.backgroundImage).toMatchObject({
        src: expect.stringMatching(/^data:image\//),
        mode: 'stretch',
      })
    expect(strip.pages.map((p) => p.transition)).toEqual([
      undefined,
      { effect: 'push', duration: 1600 },
      { effect: 'push', duration: 2200 },
    ])
    const road = await withStagePptx(deck('road'))
    expect(road.pages[1]!.transition).toEqual({ effect: 'zoom', duration: 1500 })
  })

  it('a model stage goes through withStageModels', async () => {
    const doc = deck('strip')
    doc.stage = {
      kind: 'model',
      src: 'data:model/gltf-binary;base64,',
      bounds: { center: [0, 0, 0], radius: 1 },
    }
    const spy = vi.spyOn(models, 'withStageModels')
    const out = await withStagePptx(doc)
    expect(spy).toHaveBeenCalledOnce()
    expect(spy.mock.calls[0]![2].stops).toHaveLength(3)
    expect(out.stage).toBeUndefined()
  })

  it('a deck without a stage is left as it is', async () => {
    const doc = { ...deck('strip'), stage: undefined }
    expect(await withStagePptx(doc)).toBe(doc)
  })
})
