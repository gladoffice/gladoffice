// SPDX-License-Identifier: Apache-2.0
// A deck with a stage as PowerPoint (docs/spec/slides-stage.md, 5), with a test kind.
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createGroup, createPage, createText } from '../utils/factory'
import type { ArtboardDocument } from '../types'
import * as models from './model/pptx'
import { stagePptxLosses, withStagePptx } from './pptx'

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

  it('a revealing element gets a fade entrance in PowerPoint', async () => {
    const doc = deck('strip')
    const page = doc.pages[1]!
    page.elements = [
      createText({ id: 'title', text: 'Title', role: 'title' }),
      createText({ id: 'body', text: 'Body' }),
      {
        ...createText({ id: 'own', text: 'Flies' }),
        animation: { effect: 'fly-up', duration: 400, delay: 0, trigger: 'click', order: 0 },
      },
      {
        ...createText({ id: 'pulse', text: 'Pulses' }),
        animation: { effect: 'pulse', duration: 400, delay: 0, trigger: 'click', order: 0 },
      },
    ]
    doc.stage!.stops = { ...doc.stage!.stops, [page.id]: { reveal: true } }
    const out = await withStagePptx(doc)
    const els = Object.fromEntries(out.pages[1]!.elements.map((e) => [e.id, e]))
    expect(els.title!.animation).toBeUndefined()
    expect(els.body!.animation).toMatchObject({ effect: 'fade', trigger: 'auto' })
    // its own entrance stays; an emphasis plays after the fade
    expect(els.own!.animation!.effect).toBe('fly-up')
    expect(els.pulse!.animation!.effect).toBe('fade')
    expect(els.pulse!.animations![0]!.effect).toBe('pulse')
    // a stop without reveal is left alone
    expect(out.pages[2]!.elements.every((e) => !e.animation)).toBe(true)
  })

  it('a group that holds a title is left whole by the PowerPoint reveal fade', async () => {
    const doc = deck('strip')
    const page = doc.pages[1]!
    const mixed = createGroup({ children: [createText({ role: 'heading' }), createText()] })
    const plain = createGroup({ children: [createText()] })
    page.elements = [mixed, plain]
    doc.stage!.stops = { [page.id]: { reveal: true } }
    const out = await withStagePptx(doc)
    const [withHeading, bodyOnly] = out.pages[1]!.elements
    expect(withHeading).toEqual(mixed)
    expect(bodyOnly?.animation).toMatchObject({ effect: 'fade', trigger: 'auto' })
  })

  it('a deck without a stage is left as it is', async () => {
    const doc = { ...deck('strip'), stage: undefined }
    expect(await withStagePptx(doc)).toBe(doc)
  })

  it('the PowerPoint notice names what the stage loses, per kind', () => {
    expect(stagePptxLosses({ kind: 'strip', theme: 'meadow' })).toEqual([
      "the hero's walk and jumps|stage pptx loss",
      'the parallax layers|stage pptx loss',
    ])
    expect(stagePptxLosses({ kind: 'road', theme: 'neon' })).toEqual([
      'the flight along the road|stage pptx loss',
    ])
    const model = {
      kind: 'model' as const,
      src: '',
      bounds: { center: [0, 0, 0] as [number, number, number], radius: 1 },
    }
    // a model's straight and spin moves map to Morph; bounce and burst do not
    expect(stagePptxLosses(model)).toEqual([])
    expect(stagePptxLosses({ ...model, stops: { a: { motion: 'burst' } } })).toEqual([
      'the bounce and burst moves|stage pptx loss',
    ])
    // a flat canvas maps whole; depth loses its lean, and lift only with depth
    expect(stagePptxLosses({ kind: 'canvas' })).toEqual([])
    const lifted = [{ element: { id: 'd' } as never, lift: 200 }]
    expect(stagePptxLosses({ kind: 'canvas', decorations: lifted })).toEqual([])
    expect(stagePptxLosses({ kind: 'canvas', depth: {}, decorations: lifted })).toEqual([
      "the plane's lean|stage pptx loss",
      "the decorations' lift|stage pptx loss",
    ])
    // a space always loses its flight, and only the rest it uses
    expect(stagePptxLosses({ kind: 'space' })).toEqual([
      'the camera flight between the boards|stage pptx loss',
    ])
    expect(
      stagePptxLosses({
        kind: 'space',
        environment: { sky: 'space', stars: 0.5 },
        objects: [
          { id: 'e', body: 'earth', pose: { at: [0, 0, 0] }, spin: 4 },
          { id: 'm', body: 'moon', pose: { at: [9, 0, 0] } },
        ],
        stops: { a: {}, b: { globe: { lat: 48.86, lon: 2.35 } } },
      }),
    ).toEqual([
      'the camera flight between the boards|stage pptx loss',
      "the 3D objects' moves|stage pptx loss",
      'the sky, stars and clouds in motion|stage pptx loss',
      'the flights over the globe|stage pptx loss',
    ])
    // a fixed camera maps whole: its objects are shapes that Morph moves (11.6)
    expect(
      stagePptxLosses({ kind: 'fixed', objects: [{ element: { id: 'o' } as never }] }),
    ).toEqual([])
  })
})
