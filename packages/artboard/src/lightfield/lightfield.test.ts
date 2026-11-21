// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A light field outside the video preview (docs/spec/video.md, 14, Picture): its poster, its
// still moment drawn when the poster is stale, the .glad reader and the SVG export. jsdom
// has no 2D canvas: the drawing is a fake and the context a stub.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { pageToSvg } from '../export/svg'
import { embedLiveContext } from '../embed/preview.svelte'
import type { LightFieldElement } from '../types'
import { isPosterStale, pictureSize, posterKey, renderPoster } from './poster'
import { refreshPoster } from './refresh'
import LightFieldBody from './LightFieldBody.svelte'

const drawn = vi.hoisted(() => ({ calls: [] as unknown[][] }))
vi.mock('./draw', () => ({ drawField: (...args: unknown[]) => drawn.calls.push(args) }))

const POSTER = 'data:image/png;base64,iVBORw0KGgo='

const field = (): LightFieldElement => ({
  id: 'f',
  type: 'lightfield',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  field: {
    still: 1200,
    layers: [{ kind: 'strands', form: 'vortex', count: 40 }, { kind: 'glow' }],
  },
})

const fresh = () => {
  const el = field()
  el.poster = POSTER
  el.posterOf = posterKey(el)
  return el
}

function load(el: LightFieldElement) {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = [el]
  editor.loadDoc(doc)
}
const current = () => editor.doc.pages[0]!.elements[0] as LightFieldElement

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
  drawn.calls.length = 0
  vi.restoreAllMocks()
})

describe('LightFieldBody', () => {
  it('shows the poster when it is fresh', () => {
    const el = fresh()
    const host = document.body.appendChild(document.createElement('div'))
    apps.push(mount(LightFieldBody, { target: host, props: { el } }))
    flushSync()
    expect(host.querySelector('[data-lightfield]')).not.toBeNull()
    expect(host.querySelector('img')?.getAttribute('src')).toBe(POSTER)
    expect(host.querySelector('canvas')).toBeNull()
  })

  it('draws the still moment on a canvas, loading the drawing on use, when the poster is stale', async () => {
    const ctx = {} as CanvasRenderingContext2D
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
    const el = { ...fresh(), width: 800 }
    const host = document.body.appendChild(document.createElement('div'))
    apps.push(mount(LightFieldBody, { target: host, props: { el } }))
    flushSync()
    expect(host.querySelector('img')).toBeNull()
    const canvas = host.querySelector('canvas')!
    expect(canvas).not.toBeNull()
    await vi.waitFor(() => expect(drawn.calls.length).toBe(1))
    const [drawnOn, drawnField, ms, width, height] = drawn.calls[0]!
    expect(drawnOn).toBe(ctx)
    expect(drawnField).toMatchObject({ still: 1200 })
    expect(ms).toBe(1200)
    // the element's size × devicePixelRatio (1 in jsdom)
    expect([width, height]).toEqual([800, 300])
    expect([canvas.width, canvas.height]).toEqual([800, 300])
  })

  it('stores a stale poster on the editing canvas without an undo step', async () => {
    load(field())
    editor.updateElements(['f'], (e) => {
      if (e.type === 'lightfield') e.field = { ...e.field, bloom: 2 }
    })
    const before = editor.doc
    await refreshPoster(current(), async () => POSTER)
    expect(current().poster).toBe(POSTER)
    expect(isPosterStale(current())).toBe(false)
    expect(editor.doc).not.toBe(before)
    editor.undo()
    expect(current().field.bloom).toBeUndefined()
    expect(current().poster).toBeUndefined()
  })

  it('draws a missing poster when it shows on the editing canvas', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(POSTER)
    load(field())
    const host = document.body.appendChild(document.createElement('div'))
    apps.push(
      mount(LightFieldBody, {
        target: host,
        props: { el: current() },
        context: embedLiveContext(),
      }),
    )
    flushSync()
    await vi.waitFor(() => expect(current().posterOf).toBe(posterKey(current())))
    expect(current().poster).toBe(POSTER)
  })
})

describe('the poster', () => {
  it('is keyed by the field and the rounded size, and drawn at most 2048 a side', async () => {
    const el = field()
    expect(posterKey(el)).toBe(posterKey({ ...el, width: 400.2 }))
    expect(posterKey(el)).not.toBe(posterKey({ ...el, width: 401 }))
    expect(posterKey(el)).not.toBe(posterKey({ ...el, field: { ...el.field, seed: 7 } }))
    expect(pictureSize({ width: 4096, height: 1024 })).toEqual({ width: 2048, height: 512 })
    expect(pictureSize({ width: 400, height: 300 }, 2)).toEqual({ width: 800, height: 600 })
    const paint = vi.fn(async () => POSTER)
    expect(await renderPoster(el, paint)).toEqual({ poster: POSTER, posterOf: posterKey(el) })
    expect(paint).toHaveBeenCalledWith(el.field, 400, 300)
  })
})

describe('a .glad file', () => {
  it("reads a light field's field through sanitizeField and drops one with no layer", () => {
    const doc = createDocument({ width: 1000, height: 800 })
    const messy = {
      ...field(),
      id: 'messy',
      field: {
        bloom: 99,
        layers: [{ kind: 'strands', count: 1e9, colors: ['red', '#AABBCC'] }, { kind: 'laser' }],
        keys: { 'camera.z': [{ at: 0, value: 100 }], 'nope.z': [{ at: 0, value: 1 }] },
      },
      poster: 'https://example.com/poster.png',
      posterOf: 'x',
    }
    const empty = { ...field(), id: 'empty', field: { layers: [] } }
    const none = { ...field(), id: 'none', field: undefined }
    doc.pages[0]!.elements = [messy, empty, none, fresh()] as unknown as LightFieldElement[]
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements as LightFieldElement[]
    expect(back.map((e) => e.id)).toEqual(['messy', 'f'])
    const read = back[0]!
    expect(read.field.bloom).toBe(4)
    expect(read.field.layers).toHaveLength(1)
    expect(read.field.layers[0]!.colors).toEqual(['#aabbcc'])
    expect(read.field.layers[0]!.count).toBeLessThanOrEqual(2000)
    expect(Object.keys(read.field.keys ?? {})).toEqual(['camera.z'])
    expect(read.poster).toBeUndefined()
    expect(read.posterOf).toBeUndefined()
    // a PNG poster is kept, and still fresh
    expect(back[1]!.poster).toBe(POSTER)
    expect(isPosterStale(back[1]!)).toBe(false)
  })
})

describe('the SVG export', () => {
  it('writes a light field as its poster, and leaves out one without', () => {
    const doc = createDocument({ width: 1000, height: 800 })
    doc.pages[0]!.elements = [fresh(), { ...field(), id: 'bare' }]
    const svg = pageToSvg(doc, 0)
    expect(svg).toContain(
      `<image href="${POSTER}" width="400" height="300" preserveAspectRatio="none"/>`,
    )
    expect(svg.match(/<image /g)).toHaveLength(1)
  })
})
