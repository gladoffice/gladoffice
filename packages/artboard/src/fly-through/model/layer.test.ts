// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The 3D object's layer, stills and posters (docs/spec/fly-through.md, 2.2 and 3.2). WebGL is
// not in jsdom: the poster's drawing function is a fake.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toBase64 } from '@gladoffice/platform/base64'
import { editor } from '../../store/editorStore.svelte'
import { clearPosterCache } from '../../model3d/poster'
import type { ArtboardDocument } from '../../types'
import type { ModelFlyThrough } from '../../types-fly-through'
import { createDocument, createPage } from '../../utils/factory'
import { setFlyThroughStop, flyThroughOf, flyThroughStops } from '../edit'
import { flyThroughTrack } from '../track'
import { loadFlyThroughKind } from '../load'
import { poseKey } from './pose'
import { refreshFlyThroughPosters } from './refresh'

// the kind as the editor loads it: with its stale-poster redrawing (an export's runtime has none)
const kind = await loadFlyThroughKind('model')

const drawn = vi.hoisted(() => ({ count: 0 }))
vi.mock('@gladoffice/scene3d-core/embed/draw', () => ({
  drawPoster: async () => {
    drawn.count++
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47, drawn.count])
  },
}))

const SRC = 'data:model/gltf-binary;base64,Z2xURgIAAAA='
const flyThrough = (): ModelFlyThrough => ({
  kind: 'model',
  src: SRC,
  bounds: { center: [0, 0, 0], radius: 1 },
  stops: {},
})

function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1600, height: 900 })
  doc.kind = 'deck'
  doc.pages = [createPage(), createPage()]
  doc.flyThrough = flyThrough()
  return doc
}
const trackOf = (doc: ArtboardDocument) =>
  flyThroughTrack(flyThroughOf(doc)!, flyThroughStops(doc), {
    width: doc.width,
    height: doc.height,
  })

beforeEach(() => {
  clearPosterCache()
  drawn.count = 0
})
afterEach(() => document.body.replaceChildren())

describe('the 3D object layer', () => {
  it('a stale stop poster is redrawn without an undo step', async () => {
    editor.loadDoc(deck())
    const [a, b] = editor.doc.pages.map((p) => p.id)
    editor.mapDocument((doc) =>
      setFlyThroughStop(doc, b!, { pose: { x: 400, y: 300, size: 200, rx: 0, ry: 90, rz: 0 } }),
    )
    const before = editor.doc
    await refreshFlyThroughPosters(flyThroughOf(editor.doc) as ModelFlyThrough, trackOf(editor.doc))
    const stops = (flyThroughOf(editor.doc) as ModelFlyThrough).stops!
    expect(stops[a!]!.poster).toMatch(/^data:image\/png;base64,/)
    expect(stops[b!]!.poster).toMatch(/^data:image\/png;base64,/)
    expect(stops[a!]!.poster).not.toBe(stops[b!]!.poster)
    expect(stops[b!]!.posterOf).toBe(
      poseKey(editor.doc.flyThrough as ModelFlyThrough, stops[b!]!.pose!, editor.doc),
    )
    expect(editor.doc).not.toBe(before)
    // fresh posters are not drawn again
    await refreshFlyThroughPosters(flyThroughOf(editor.doc) as ModelFlyThrough, trackOf(editor.doc))
    expect(drawn.count).toBe(2)
    // undo goes back past the pose, not to the poster-less state of the same pose
    editor.undo()
    expect((flyThroughOf(editor.doc) as ModelFlyThrough).stops?.[b!]?.pose).toBeUndefined()
  })

  it('shows the stop poster in edit mode and draws it again when stale', async () => {
    editor.loadDoc(deck())
    const host = document.body.appendChild(document.createElement('div'))
    const layer = kind.mount(host, editor.doc.flyThrough!, trackOf(editor.doc), {
      width: 1600,
      height: 900,
      mode: 'edit',
      reduced: false,
      light: false,
    })
    await layer.ready
    // both stops stand at the default pose: one drawing, two posters
    const stops = () => Object.values((flyThroughOf(editor.doc) as ModelFlyThrough).stops ?? {})
    await vi.waitFor(() => expect(stops().filter((s) => s.poster)).toHaveLength(2))
    expect(drawn.count).toBe(1)
    layer.update(editor.doc.flyThrough!, trackOf(editor.doc))
    layer.draw(1)
    const img = host.querySelector<HTMLImageElement>('img[data-fly-through-model-poster]')!
    expect(img.src).toBe(
      `data:image/png;base64,${toBase64(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]))}`,
    )
    expect(img.style.pointerEvents).toBe('none')
    layer.destroy()
    expect(host.children).toHaveLength(0)
  })

  it("a hidden poster stays hidden under an exported page's img{display:block}", async () => {
    // the export's reset (export/html/shells.ts) beats the hidden attribute: two objects, the
    // poster at another pose under the live one (owner report, 2026-11-27)
    const style = document.head.appendChild(document.createElement('style'))
    style.textContent = 'img{display:block}'
    const host = document.body.appendChild(document.createElement('div'))
    const doc = deck()
    const layer = kind.mount(host, doc.flyThrough!, trackOf(doc), {
      width: 1600,
      height: 900,
      mode: 'show',
      reduced: false,
      light: false,
    })
    await layer.ready
    const img = host.querySelector<HTMLImageElement>('img[data-fly-through-model-poster]')!
    expect(img.getAttribute('src')).toBeNull()
    // inline, so no page CSS shows it (jsdom's cascade lets [hidden] win either way)
    expect(img.style.display).toBe('none')
    layer.destroy()
    style.remove()
  })

  it('stills are the stop posters; the slides cross-fade over the first and last 40 %', async () => {
    const doc = deck()
    const track = trackOf(doc)
    expect(await kind.still(doc.flyThrough!, track, 0, { width: 800, height: 450 })).toMatch(
      /^data:image\/png/,
    )
    expect(drawn.count).toBe(1)
    expect(kind.planes(track, 0)).toEqual([{ index: 0, transform: 'none', opacity: 1, z: 1 }])
    const mid = kind.planes(track, 0.5)
    expect(mid.map((s) => s.opacity)).toEqual([0, 0])
    const early = kind.planes(track, 0.2)
    expect(early[0]!.opacity).toBeCloseTo(0.5)
    expect(early[1]!.opacity).toBe(0)
    expect(kind.planes(track, 0.9)[1]!.opacity).toBeCloseTo(0.75)
  })
})
