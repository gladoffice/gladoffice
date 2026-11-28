// SPDX-License-Identifier: Apache-2.0
import { exportPptx, loadDataUrl } from '@gladoffice/pptx-artboard'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'
import { withFlyThroughPptx } from '../pptx'

const { pics, slideFace } = vi.hoisted(() => {
  const pics: Record<string, string> = {
    a: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    b: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  }
  return {
    pics,
    slideFace: vi.fn(async (_doc: ArtboardDocument, id: string) => pics[id] ?? null),
  }
})
vi.mock('../slide-faces', () => ({ slideFace }))

it("a canvas deck in PowerPoint pictures every board's slide on the other slides, paired by Morph", async () => {
  const doc: ArtboardDocument = {
    ...createDocument({ width: 960, height: 540 }),
    kind: 'deck',
    pages: ['a', 'b', 'camera', 'missing'].map((id) => ({
      ...createPage(),
      id,
      elements: [createText({ id: `own-${id}`, name: `Own ${id}`, text: id })],
    })),
    flyThrough: {
      kind: 'canvas',
      stops: { camera: { camera: true }, b: { reveal: true } },
      boards: {
        a: { x: 960, y: 540, rotation: 90, scale: 4 },
        b: { x: 1160, y: 840, rotation: 45, scale: 2 },
      },
    },
  }
  // Enable the browser's face path, then write the file with Node's ZIP implementation.
  vi.stubGlobal('document', {})
  const out = await withFlyThroughPptx(doc).finally(() => vi.unstubAllGlobals())
  const names = out.pages.map((page) => page.elements.map((el) => el.name))
  expect(names).toEqual([
    ['!!canvas-plane', '!!canvas-face-b', 'Own a'],
    ['!!canvas-plane', '!!canvas-face-a', 'Own b'],
    ['!!canvas-plane', '!!canvas-face-a', '!!canvas-face-b', 'Own camera'],
    ['!!canvas-plane', '!!canvas-face-a', '!!canvas-face-b', 'Own missing'],
  ])
  for (const [index, id] of [
    [1, 'a'],
    [0, 'b'],
  ] as const) {
    const picture = out.pages[index]!.elements[1]
    expect(picture).toMatchObject({ type: 'image', src: pics[id] })
    expect(out.pages[2]!.elements.find((el) => el.name === `!!canvas-face-${id}`)).toMatchObject({
      src: pics[id],
    })
  }
  const bOnA = out.pages[0]!.elements[1]!
  expect(bOnA).toMatchObject({ width: 240, height: 135, rotation: -45 })
  expect(bOnA.x).toBeCloseTo(397.5)
  expect(bOnA.y).toBeCloseTo(177.5)
  expect(slideFace.mock.calls.map(([, id]) => id)).toEqual(['a', 'b', 'missing'])
  expect(slideFace).toHaveBeenCalledWith(expect.anything(), 'b', { scale: 1, reveal: 0 })
  expect(out.pages[1]!.elements.map((el) => el.animation?.effect)).toEqual([
    undefined,
    undefined,
    'fade',
  ])

  // Stand in for the browser's PNG fallback when PowerPoint loads the plane SVG.
  const loadImage = (src: string) =>
    loadDataUrl(src.startsWith('data:image/svg+xml') ? pics.a! : src)
  const parts = unzipSync((await exportPptx(out, { loadImage })).bytes)
  for (const [i, expected] of names.entries()) {
    const xml = strFromU8(parts[`ppt/slides/slide${i + 1}.xml`]!)
    expect(xml).toMatch(/<p159:morph\b/)
    expect([...xml.matchAll(/name="(!!canvas-[^"]+)"/g)].map((m) => m[1])).toEqual(
      expected.slice(0, -1),
    )
    const text = /<a:t(?: [^>]*)?>([^<]*)<\/a:t>/.exec(xml)
    expect(text?.[1]).toBe(doc.pages[i]!.id)
    expect(text!.index).toBeGreaterThan(xml.lastIndexOf('</p:pic>'))
  }
})
