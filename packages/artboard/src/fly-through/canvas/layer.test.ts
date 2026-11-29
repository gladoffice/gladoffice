// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../../types'
import type { CanvasFlyThrough } from '../../types-fly-through'
import { createDocument, createPage, createShape } from '../../utils/factory'
import { setFlyThroughFaces } from '../faces'
import { setLayersPart } from '../layers/hook'
import * as layers from '../layers/part'
import { flyThroughTrack } from '../track'
import { kind } from './index'
import { canvasNodes, setCanvasArt } from './paint'
import { canvasArt } from './art'
import { withCanvasPlane, CANVAS_PLANE_NAME } from './pptx'

const frame = { width: 1920, height: 1080 }
const refs = [{ id: 'a' }, { id: 'b' }]
const flyThrough: CanvasFlyThrough = {
  kind: 'canvas',
  depth: { tilt: 10 },
  boards: { b: { x: 3000, y: 2000, rotation: 15 } },
  decorations: [
    {
      element: { ...createShape(), id: 'd1', x: 1400, y: 900, width: 200, height: 120 },
      lift: 300,
    },
  ],
}
setCanvasArt(canvasArt)
setLayersPart(layers)

describe('the canvas layer', () => {
  it('draws the plane, a card per board and the decorations, moved on draw', async () => {
    const host = document.createElement('div')
    const track = flyThroughTrack(flyThrough, refs, frame)
    const layer = kind.mount(host, flyThrough, track, {
      ...frame,
      mode: 'show',
      reduced: false,
      light: false,
    })
    await layer.ready
    const cards = host.querySelectorAll<HTMLElement>('[data-board]')
    const deco = host.querySelector<HTMLElement>('[data-decoration="d1"]')!
    expect(cards).toHaveLength(2)
    expect(deco.querySelector('svg')).not.toBeNull()
    layer.draw(0)
    expect(cards[0]!.style.transform).toBe('translate3d(0px, 0px, 0px) rotate(0deg) scale(1)')
    // a lifted decoration stands towards the camera, with a shadow
    expect(deco.style.transform).toMatch(/^perspective\(2160px\) translate3d\([^)]*, 300px\)/)
    expect(deco.style.filter).toMatch(/drop-shadow/)
    layer.draw(0.5, true)
    expect(cards[0]!.style.transform).toMatch(/rotateX\(10deg\)/)
    // reduced motion cuts
    const cut = kind.mount(document.createElement('div'), flyThrough, track, {
      ...frame,
      mode: 'show',
      reduced: true,
      light: true,
    })
    cut.draw(0.4)
    layer.destroy()
    cut.destroy()
    expect(host.children).toHaveLength(0)
  })

  it('background layers move behind and in front of the canvas cards and decoration', () => {
    const host = document.createElement('div')
    const layered: CanvasFlyThrough = {
      ...flyThrough,
      layers: [
        { colors: ['#223344'], depth: 0.5 },
        { colors: ['#556677'], depth: 2 },
      ],
    }
    const layer = kind.mount(host, layered, flyThroughTrack(layered, refs, frame), {
      ...frame,
      mode: 'show',
      reduced: false,
      light: false,
    })
    const root = host.firstElementChild!
    const back = root.firstElementChild!.querySelector('[data-back-layer="0"]')!
    const front = root.lastElementChild!.querySelector('[data-back-layer="1"]')!
    expect(root.children[1]?.hasAttribute('data-board')).toBe(true)
    expect(root.children[root.children.length - 2]?.hasAttribute('data-decoration')).toBe(true)
    const atRest = [back, front].map((el) => el.getAttribute('transform'))
    layer.draw(0.5, true)
    for (const [i, el] of [back, front].entries())
      expect(el.getAttribute('transform')).not.toBe(atRest[i])
    layer.destroy()
  })

  it('a detail board lying on a larger one is drawn over it', () => {
    const nested: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { a: { x: 960, y: 540, scale: 0.5 }, b: { x: 960, y: 540, scale: 2 } },
    }
    const keys = canvasNodes(nested, flyThroughTrack(nested, refs, frame)).map((n) => n.key)
    expect(keys).toEqual(['b:b', 'b:a'])
  })

  it('in edit mode the other boards carry their slides as pictures', async () => {
    const host = document.createElement('div')
    const track = flyThroughTrack(flyThrough, refs, frame)
    const layer = kind.mount(host, flyThrough, track, {
      ...frame,
      mode: 'edit',
      reduced: false,
      light: false,
    })
    setFlyThroughFaces(layer, async (i) => `data:image/png;base64,${i}`)
    await new Promise((r) => setTimeout(r, 0))
    layer.draw(0)
    const pics = [...host.querySelectorAll<HTMLImageElement>('[data-board] img')]
    expect(pics.map((p) => p.style.visibility)).toEqual(['hidden', ''])
  })

  it('a canvas still is SVG made without a canvas', async () => {
    const track = flyThroughTrack(flyThrough, refs, frame)
    const url = await kind.still(flyThrough, track, 0.5, frame)
    expect(url).toMatch(/^data:image\/svg\+xml;/)
    const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
    expect(svg).toContain('<rect width="100%" height="100%" fill="#eeeae3"/>')
    expect(svg.match(/<rect [^>]*transform="matrix/g)).toHaveLength(2)
    expect(svg).toContain('feDropShadow')
    // the decoration's own markup, its ids its own
    expect(svg).toMatch(/<g transform="matrix\([^"]*\)" filter="url\(#ds2\)"><svg/)
  })

  it("a canvas deck exports to pptx with the plane picture placed by each slide's camera and Morph", async () => {
    const doc: ArtboardDocument = { ...createDocument(frame), kind: 'deck' }
    doc.pages = [
      { ...createPage(), id: 'a' },
      { ...createPage(), id: 'b' },
    ]
    doc.flyThrough = flyThrough
    const track = flyThroughTrack(flyThrough, refs, frame)
    const out = await withCanvasPlane(doc, flyThrough, track)
    expect(out.flyThrough).toBeUndefined()
    const [p0, p1] = out.pages.map((p) => p.elements[0]!)
    expect(p0).toMatchObject({ type: 'image', name: CANVAS_PLANE_NAME, rotation: 0 })
    expect(p1).toMatchObject({ type: 'image', name: CANVAS_PLANE_NAME, rotation: -15 })
    expect((p0 as { src: string }).src).toBe((p1 as { src: string }).src)
    // the first slide's board fills the slide: the picture lies so its board is at the frame
    expect(p0!.x).toBeLessThanOrEqual(0)
    expect(out.pages[1]!.transition).toEqual({ effect: 'morph', duration: 1500 })
    expect(out.pages[0]!.background).toBe('#eeeae3')
  })
})
