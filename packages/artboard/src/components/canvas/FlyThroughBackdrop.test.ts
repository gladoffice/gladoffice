// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The render hook (docs/spec/fly-through.md, 2.3): the fly-through behind a page's elements.
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createShape } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { pageShot } from '../../fly-through/shot'
import PageRenderer from './PageRenderer.svelte'

// the road's billboards ahead: which pictures the backdrop hands the layer
const faceCalls = vi.hoisted(() => [] as unknown[][])
vi.mock('../../fly-through/faces', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../fly-through/faces')>()
  return {
    ...real,
    setFlyThroughFaces: (...args: Parameters<typeof real.setFlyThroughFaces>) => {
      faceCalls.push(args)
      real.setFlyThroughFaces(...args)
    },
  }
})
vi.mock('../../fly-through/slide-faces', () => ({
  slideFace: async (_doc: unknown, id: string | undefined) => `data:image/png;base64,${id}`,
}))

afterEach(() => document.body.replaceChildren())

function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), { ...createPage(), hidden: true }, createPage()]
  doc.flyThrough = { kind: 'strip', theme: 'meadow' }
  return doc
}

/** the backdrop once its module has loaded */
const backdropOf = (target: Element) =>
  vi.waitFor(() => {
    const el = target.querySelector<HTMLElement>('.fly-through-backdrop')
    if (!el) throw new Error('no backdrop yet')
    return el
  })

/** settle the dynamic imports and the still's promise */
const settle = async () => {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 0))
    await tick()
  }
}

describe('the render hook', () => {
  it('pageShot puts each slide at its stop, a hidden one at the stop before, a master at none', () => {
    const doc = deck()
    expect(pageShot(doc, doc.pages[0]!, 'edit')).toMatchObject({ t: 0, mode: 'edit' })
    expect(pageShot(doc, doc.pages[1]!, 'still')!.t).toBe(0)
    expect(pageShot(doc, doc.pages[2]!, 'still', true)).toMatchObject({ t: 1, light: true })
    expect(pageShot(doc, doc.pages[2]!, 'still')!.stops.map((s) => s.id)).toEqual([
      doc.pages[0]!.id,
      doc.pages[2]!.id,
    ])
    expect(pageShot(doc, createPage(), 'still')).toBeUndefined()
    expect(pageShot({ ...doc, flyThrough: undefined }, doc.pages[0]!, 'still')).toBeUndefined()

    const site = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const section = { ...createShape(), role: 'section' as const }
    site.pages = [{ ...createPage(), elements: [section], height: 3000 }]
    site.pages[0]!.flyThrough = { kind: 'road', theme: 'neon' }
    expect(pageShot(site, site.pages[0]!, 'edit')).toMatchObject({
      t: 0,
      frame: { width: 1440, height: 900 },
      stops: [{ id: section.id }],
    })
  })

  it("without a shot nothing of the fly-through loads; a still shot shows its kind's still", async () => {
    const doc = deck()
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target,
      props: { page: doc.pages[0]!, width: 1920, height: 1080 },
    })
    flushSync()
    await settle()
    expect(target.querySelector('.fly-through-backdrop, [data-fly-through-still]')).toBeNull()
    void unmount(app)

    const shot = pageShot(doc, doc.pages[2]!, 'still', true)!
    const app2 = mount(PageRenderer, {
      target,
      props: { page: doc.pages[2]!, width: 1920, height: 1080, flyThrough: shot },
    })
    flushSync()
    const backdrop = await backdropOf(target)
    expect(backdrop.dataset.flyThrough).toBe('strip')
    await vi.waitFor(() => expect(backdrop.querySelector('img')).not.toBeNull())
    // between the background picture and the elements: the backdrop comes first
    expect(backdrop.parentElement!.firstElementChild).toBe(backdrop)
    expect(backdrop.querySelector('img')!.getAttribute('src')).toMatch(
      /^data:image\/(png|svg\+xml)[;,]/,
    )
    void unmount(app2)
  })

  it('a still made beforehand draws at once (the exports)', () => {
    const doc = deck()
    const shot = { ...pageShot(doc, doc.pages[0]!, 'still')!, still: 'data:image/png;base64,AAAA' }
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target,
      props: { page: doc.pages[0]!, width: 1920, height: 1080, flyThrough: shot },
    })
    flushSync()
    expect(target.querySelector('[data-fly-through-still]')!.getAttribute('src')).toBe(shot.still)
    void unmount(app)
  })

  it("in edit mode the live layer mounts, locked, and draws the shot's t", async () => {
    const { loadFlyThroughKind } = await import('../../fly-through/load')
    const kind = await loadFlyThroughKind('strip')
    const draw = vi.fn()
    const destroy = vi.fn()
    const mountSpy = vi.spyOn(kind, 'mount').mockImplementation((host) => {
      host.append(document.createElement('canvas'))
      return { ready: Promise.resolve(), draw, resize() {}, update() {}, destroy }
    })
    const doc = deck()
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target,
      props: {
        page: doc.pages[2]!,
        width: 1920,
        height: 1080,
        flyThrough: pageShot(doc, doc.pages[2]!, 'edit'),
      },
    })
    flushSync()
    const backdrop = await backdropOf(target)
    await vi.waitFor(() => expect(backdrop.querySelector('canvas')).not.toBeNull())
    expect(mountSpy.mock.calls[0]![3]).toMatchObject({ width: 1920, height: 1080, mode: 'edit' })
    expect(draw).toHaveBeenCalledWith(1)
    void unmount(app)
    flushSync()
    expect(destroy).toHaveBeenCalled()
    mountSpy.mockRestore()
  })

  it('a road in edit mode gives its layer the slides ahead as pictures', async () => {
    const { loadFlyThroughKind } = await import('../../fly-through/load')
    const kind = await loadFlyThroughKind('road')
    const layer = { ready: Promise.resolve(), draw() {}, resize() {}, update() {}, destroy() {} }
    const mountSpy = vi.spyOn(kind, 'mount').mockReturnValue(layer)
    const doc = { ...deck(), flyThrough: { kind: 'road' as const, theme: 'neon' } }
    // only the canvas's road shots carry the pictures
    expect(pageShot(doc, doc.pages[0]!, 'still')!.faces).toBeUndefined()
    const strip = deck()
    expect(pageShot(strip, strip.pages[0]!, 'edit')!.faces).toBeUndefined()
    const shot = pageShot(doc, doc.pages[0]!, 'edit')!
    expect(pageShot(doc, doc.pages[2]!, 'edit')!.faces).toBe(shot.faces)
    faceCalls.length = 0
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target,
      props: { page: doc.pages[0]!, width: 1920, height: 1080, flyThrough: shot },
    })
    flushSync()
    await vi.waitFor(() => expect(faceCalls.length).toBeGreaterThan(0))
    expect(faceCalls[0]![0]).toBe(layer)
    // stop 1 is the third page (the second is hidden)
    expect(await (faceCalls[0]![1] as (i: number) => Promise<string>)(1)).toBe(
      `data:image/png;base64,${doc.pages[2]!.id}`,
    )
    void unmount(app)
    mountSpy.mockRestore()
  })
})
