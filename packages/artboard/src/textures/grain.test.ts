// SPDX-License-Identifier: Apache-2.0
// Grain and halftone (docs/spec/editors/design-styles.md, Grain and halftone; audit K2).
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'
import { applyDesignOps } from '../agent/design-ops'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { pageToSvg } from '../export/svg'
import PageRenderer from '../components/canvas/PageRenderer.svelte'
import { cleanGrain, grainSvg } from './grain'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function doc(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.pages[0]!.elements.push(createImage({ id: 'p', src: PNG, width: 400, height: 300 }))
  return d
}
const run = (d: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(d, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  return out.doc
}

describe('grain and halftone', () => {
  it('a grain is clamped to its ranges and seeded', () => {
    expect(cleanGrain({ kind: 'film', amount: 2, size: 99 })).toEqual({
      kind: 'film',
      amount: 1,
      size: 8,
    })
    expect(cleanGrain({ kind: 'halftone', amount: 0.3 })).toEqual({
      kind: 'halftone',
      amount: 0.3,
      size: 8,
    })
    expect(cleanGrain({ kind: 'riso', amount: 0.3 })).toBeUndefined()
    expect(cleanGrain({ kind: 'film', amount: 0 })).toBeUndefined()
    // the same markup every time: exports match the canvas
    const g = { kind: 'film', amount: 0.2, size: 2 } as const
    expect(grainSvg(g, 'a')).toBe(grainSvg(g, 'a'))
    expect(grainSvg(g, 'a')).toMatch(/<feTurbulence [^>]*seed="7"/)
    expect(grainSvg({ kind: 'halftone', amount: 0.2, size: 10 }, 'b')).toMatch(
      /<pattern id="b" width="10" height="10"[^>]*rotate\(45\)/,
    )
  })

  it('setGrain puts a grain on a picture and on a page', () => {
    let d = run(doc(), [
      { op: 'setGrain', id: 'p', grain: { kind: 'film', amount: 0.25, size: 2 } },
      { op: 'setGrain', page: 0, grain: { kind: 'halftone', amount: 0.4, size: 12 } },
    ])
    expect((d.pages[0]!.elements[0] as ImageElement).grain).toEqual({
      kind: 'film',
      amount: 0.25,
      size: 2,
    })
    expect(d.pages[0]!.grain).toEqual({ kind: 'halftone', amount: 0.4, size: 12 })
    d = run(d, [{ op: 'setGrain', page: 0, grain: null }])
    expect('grain' in d.pages[0]!).toBe(false)
  })

  it('setGrain refuses an element that is not a picture', () => {
    const out = applyDesignOps(doc(), [
      { op: 'addElement', page: 0, element: { type: 'text', id: 't', text: 'Hi' } },
      { op: 'setGrain', id: 't', grain: { kind: 'film', amount: 0.2 } },
    ])
    expect('failure' in out && out.failure.error).toMatch(/picture/)
  })

  it('a grain survives a .glad round trip', () => {
    const d = run(doc(), [
      { op: 'setGrain', id: 'p', grain: { kind: 'film', amount: 0.25, size: 2 } },
      { op: 'setGrain', page: 0, grain: { kind: 'halftone', amount: 0.4, size: 12 } },
    ])
    const back = parseGladOfficeFile(serializeDoc(d))
    expect((back.pages[0]!.elements[0] as ImageElement).grain).toEqual({
      kind: 'film',
      amount: 0.25,
      size: 2,
    })
    expect(back.pages[0]!.grain).toEqual({ kind: 'halftone', amount: 0.4, size: 12 })
    // a malformed grain is dropped
    const raw = JSON.parse(serializeDoc(d))
    raw.pages[0].grain = { kind: 'riso', amount: 1 }
    expect(parseGladOfficeFile(JSON.stringify(raw)).pages[0]!.grain).toBeUndefined()
  })

  it('the page and its pictures draw their grain over them', () => {
    const d = run(doc(), [
      { op: 'setGrain', id: 'p', grain: { kind: 'film', amount: 0.25, size: 2 } },
      { op: 'setGrain', page: 0, grain: { kind: 'halftone', amount: 0.4, size: 12 } },
    ])
    const target = document.createElement('div')
    const app = mount(PageRenderer, {
      target,
      props: { page: d.pages[0]!, width: 800, height: 600 },
    })
    flushSync()
    const layers = target.querySelectorAll<HTMLElement>('[data-grain]')
    expect([...layers].map((l) => l.dataset.grain)).toEqual(['film', 'halftone'])
    // the picture's lies inside its clip; the page's is the page's last layer
    expect(layers[0]!.closest('[data-image-clip]')).not.toBeNull()
    expect(layers[1]!.parentElement?.hasAttribute('data-artboard-page')).toBe(true)
    expect(layers[1]!.style.mixBlendMode).toBe('multiply')
    expect(layers[1]!.style.opacity).toBe('0.4')
    unmount(app)
  })

  it('the SVG export draws the grain', () => {
    const d = run(doc(), [
      { op: 'setGrain', id: 'p', grain: { kind: 'film', amount: 0.25, size: 2 } },
      { op: 'setGrain', page: 0, grain: { kind: 'halftone', amount: 0.4, size: 12 } },
    ])
    const svg = pageToSvg(d, 0)
    expect(svg).toMatch(/<feTurbulence/)
    expect(svg).toMatch(/mix-blend-mode:multiply/)
  })
})
