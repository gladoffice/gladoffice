// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The render hook (docs/spec/slides-stage.md, 2.3): the stage behind a page's elements.
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createShape } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { pageShot } from '../../stage/shot'
import PageRenderer from './PageRenderer.svelte'

afterEach(() => document.body.replaceChildren())

function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), { ...createPage(), hidden: true }, createPage()]
  doc.stage = { kind: 'strip', theme: 'meadow' }
  return doc
}

/** the backdrop once its module has loaded */
const backdropOf = (target: Element) =>
  vi.waitFor(() => {
    const el = target.querySelector<HTMLElement>('.stage-backdrop')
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
    expect(pageShot({ ...doc, stage: undefined }, doc.pages[0]!, 'still')).toBeUndefined()

    const site = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const section = { ...createShape(), role: 'section' as const }
    site.pages = [{ ...createPage(), elements: [section], height: 3000 }]
    site.pages[0]!.stage = { kind: 'road', theme: 'neon' }
    expect(pageShot(site, site.pages[0]!, 'edit')).toMatchObject({
      t: 0,
      frame: { width: 1440, height: 900 },
      stops: [{ id: section.id }],
    })
  })

  it("without a shot nothing of the stage loads; a still shot shows its kind's still", async () => {
    const doc = deck()
    const target = document.body.appendChild(document.createElement('div'))
    const app = mount(PageRenderer, {
      target,
      props: { page: doc.pages[0]!, width: 1920, height: 1080 },
    })
    flushSync()
    await settle()
    expect(target.querySelector('.stage-backdrop, [data-stage-still]')).toBeNull()
    void unmount(app)

    const shot = pageShot(doc, doc.pages[2]!, 'still', true)!
    const app2 = mount(PageRenderer, {
      target,
      props: { page: doc.pages[2]!, width: 1920, height: 1080, stage: shot },
    })
    flushSync()
    const backdrop = await backdropOf(target)
    expect(backdrop.dataset.stage).toBe('strip')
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
      props: { page: doc.pages[0]!, width: 1920, height: 1080, stage: shot },
    })
    flushSync()
    expect(target.querySelector('[data-stage-still]')!.getAttribute('src')).toBe(shot.still)
    void unmount(app)
  })

  it("in edit mode the live layer mounts, locked, and draws the shot's t", async () => {
    const { loadStageKind } = await import('../../stage/load')
    const kind = await loadStageKind('strip')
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
        stage: pageShot(doc, doc.pages[2]!, 'edit'),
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
})
