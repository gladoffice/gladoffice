// SPDX-License-Identifier: Apache-2.0
// Element times in the video export's frames (docs/spec/editors/design-animation.md,
// Video and animated GIF export › Element times; docs/spec/video.md, 1): every element
// kind follows its window, also in a video read back from its file.
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, CanvasElement, ElementTime } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../gladoffice-file'
import { planVideo } from './plan'
import { splitLayers } from './split'
import { frameScene } from './scene'

const SVG = `data:image/svg+xml;base64,${btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#d02020"/></svg>',
)}`

function video(elements: CanvasElement[]): ArtboardDocument {
  const doc = createDocument({ name: 'Times', width: 1920, height: 1080 })
  doc.kind = 'video'
  const page = createPage('#ffffff')
  page.elements = elements
  page.advanceAfter = 3000
  doc.pages = [page]
  return doc
}

/** the doc as a file and back, as a dropped or reopened `.glad` reaches the export */
const reread = (doc: ArtboardDocument) => parseGladOfficeFile(serializeDoc(doc))

/** the ids of the elements the export's frame at `t` ms draws */
function drawnAt(doc: ArtboardDocument, times: number[]): string[][] {
  const plan = planVideo(doc, { pages: [0], perPage: 3000 })
  const p = plan.pages[0]!
  const { meta, units } = splitLayers(
    doc.pages[0]!,
    doc.width,
    doc.height,
    p.timeline,
    p.clicks,
    true,
  )
  return times.map((t) =>
    frameScene(plan, t, () => ({ meta }))
      .flatMap((d) => d.ops)
      .flatMap((op) => units[op.layer]!.map((u) => u.el.id))
      .filter((id) => id !== 'bg')
      .sort(),
  )
}

const text = (id: string, time: ElementTime, x = 100) =>
  createText({ id, text: id.toUpperCase(), x, y: 100, width: 400, height: 200, time })

describe('element times in the video export', () => {
  it('two texts in disjoint windows: each frame draws only the text whose window it is in', () => {
    const doc = video([text('a', { end: 1000 }), text('b', { start: 1000, end: 2000 }, 600)])
    for (const d of [doc, reread(doc)])
      expect(drawnAt(d, [500, 1500, 2500])).toEqual([['a'], ['b'], []])
  })

  it('a video read from its file draws a text with a window shorter than 100 ms only inside it', () => {
    // a counter: one text per value, each shown for 70 ms (video-v3, 2026-11-17)
    const doc = video([
      text('n1', { end: 1000 }),
      text('n2', { start: 1000, end: 1070 }),
      text('n3', { start: 1070 }),
    ])
    const back = reread(doc)
    expect(back.pages[0]!.elements.map((e) => e.time)).toEqual([
      { end: 1000 },
      { start: 1000, end: 1070 },
      { start: 1070 },
    ])
    expect(drawnAt(back, [500, 1030, 1500])).toEqual([['n1'], ['n2'], ['n3']])
  })

  it('a shape, a picture, a group and an SVG asset follow their windows as texts do', () => {
    const shape = createShape({
      id: 'shape',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      time: { end: 1000 },
    })
    const picture = createImage({
      id: 'picture',
      src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
      x: 200,
      y: 0,
      width: 100,
      height: 100,
      time: { start: 1000, end: 1050 },
    })
    const asset = createImage({
      id: 'asset',
      src: SVG,
      x: 400,
      y: 0,
      width: 100,
      height: 100,
      time: { start: 1050, end: 2000 },
    })
    const group = {
      id: 'group',
      type: 'group',
      x: 600,
      y: 0,
      width: 200,
      height: 100,
      rotation: 0,
      opacity: 1,
      time: { start: 2000 },
      children: [createShape({ id: 'inner', x: 600, y: 0, width: 100, height: 100 })],
    } as unknown as CanvasElement
    const doc = video([shape, picture, asset, group])
    for (const d of [doc, reread(doc)])
      expect(drawnAt(d, [500, 1020, 1500, 2500])).toEqual([
        ['shape'],
        ['picture'],
        ['asset'],
        ['inner'],
      ])
  })
})
