// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A fly-through's decorations and looks are document data drawn as inline SVG in the app's
// page (docs/spec/fly-through.md, 10.4 and 13.4; architecture.md, Outside content): text,
// picture addresses and colours from someone else's .glad must not add live markup.
import { describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument, CanvasElement } from '../types'
import type { CanvasFlyThrough, FixedFlyThrough, FlyThrough } from '../types-fly-through'
import { readGlad, writeGlad } from '../export/glad-package'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import { canvasArt } from './canvas/art'
import { setCanvasArt } from './canvas/paint'
import { kind as canvasKind } from './canvas/index'
import { kind as fixedKind } from './fixed/index'
import { flyThroughTrack } from './track'

const HOSTILE = `"'><script>alert(1)</script><svg onload="alert(1)"><img src=x onerror=alert(1)>`
const box = { x: 0, y: 0, width: 200, height: 100 }

/** one hostile element of each kind that carries text, a picture address or a colour */
const hostile = (): CanvasElement[] => [
  createText({ ...box, id: 't', text: HOSTILE, fontFamily: HOSTILE, color: HOSTILE }),
  createImage({ ...box, id: 'i', src: `javascript:alert(1)${HOSTILE}`, borderColor: HOSTILE }),
  createShape({ ...box, id: 's', fill: HOSTILE, stroke: HOSTILE, strokeWidth: 2 }),
]

async function opened(flyThrough: FlyThrough): Promise<FlyThrough> {
  const doc: ArtboardDocument = createDocument({ name: 'F', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = [
    { id: 'a', background: '#ffffff', elements: [] },
    { id: 'b', background: '#ffffff', elements: [] },
  ]
  doc.flyThrough = flyThrough
  return (await readGlad(await writeGlad(doc))).flyThrough!
}

/** every live element or attribute the markup made */
function live(root: Element): string[] {
  const out: string[] = []
  for (const el of root.querySelectorAll('*')) {
    const tag = el.localName.toLowerCase()
    if (['script', 'foreignobject', 'iframe', 'img', 'object', 'embed', 'a'].includes(tag))
      out.push(tag)
    for (const a of el.attributes) {
      if (/^on/i.test(a.name)) out.push(`${tag} ${a.name}`)
      if (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value)) out.push(`${tag} ${a.name}`)
    }
  }
  return out
}

/** the text the drawn SVG of `selector` holds: the hostile text stays text */
const text = (root: Element, selector: string) =>
  [...root.querySelectorAll(`${selector} svg tspan`)].map((t) => t.textContent).join('')

const mount = (k: typeof canvasKind, flyThrough: FlyThrough) => {
  const host = document.createElement('div')
  const track = flyThroughTrack(flyThrough, [{ id: 'a' }, { id: 'b' }], {
    width: 1920,
    height: 1080,
  })
  k.mount(host, flyThrough, track, {
    width: 1920,
    height: 1080,
    mode: 'show',
    reduced: false,
    light: false,
  })
  return host
}

setCanvasArt(canvasArt)
// jsdom lays out no text: one line holding the whole text, as a browser's measure would give
vi.mock('../export/measureText', () => ({
  measureTextLines: (el: { text: string }) => [{ y: 20, segments: [{ x: 0, text: el.text }] }],
}))

describe('a fly-through from an outside .glad', () => {
  it("a canvas decoration's text, picture and colours add no live markup", async () => {
    const flyThrough = await opened({
      kind: 'canvas',
      decorations: hostile().map((element) => ({ element })),
    } satisfies CanvasFlyThrough)
    const host = mount(canvasKind, flyThrough)
    expect(host.querySelectorAll('[data-decoration] svg').length).toBeGreaterThan(0)
    expect(live(host)).toEqual([])
    expect(text(host, '[data-decoration="t"]')).toBe(HOSTILE)
  })

  it("a fixed camera object's looks and state colours add no live markup", async () => {
    const flyThrough = await opened({
      kind: 'fixed',
      objects: hostile().map((element) => ({
        element,
        states: { b: { fill: `red" onload="alert(1)`, color: `red" onload="alert(1)` } },
      })),
    } satisfies FixedFlyThrough)
    const host = mount(fixedKind, flyThrough)
    expect(host.querySelectorAll('[data-look] svg').length).toBeGreaterThan(0)
    expect(live(host)).toEqual([])
    // the reader dropped the hostile state colours (safeColor): its own look alone, the text as text
    expect(text(host, '[data-fixed-object="t"]')).toBe(HOSTILE)
  })
})
