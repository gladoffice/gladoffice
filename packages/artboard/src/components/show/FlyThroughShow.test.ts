// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A deck's fly-through in a show (docs/spec/fly-through.md, 2.4), with the placeholder kind.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createText } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { loadFlyThroughKind } from '../../fly-through/load'
import FlyThroughShow from './FlyThroughShow.svelte'
import { ui } from '../uiState.svelte'

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [0, 1, 2].map((i) => ({
    ...createPage(),
    elements: [createText({ text: `Slide ${i + 1}` })],
  }))
  const stops = Object.fromEntries(doc.pages.map((p) => [p.id, { duration: 300 }]))
  doc.flyThrough = { kind: 'strip', theme: 'meadow', stops }
  return doc
}

async function shown(doc: ArtboardDocument, reduced = false) {
  const kind = await loadFlyThroughKind(doc.flyThrough!.kind)
  const draw = vi.fn()
  vi.spyOn(kind, 'mount').mockImplementation(() => ({
    ready: Promise.resolve(),
    draw,
    resize() {},
    update() {},
    destroy() {},
  }))
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(FlyThroughShow, { target, props: { doc, index: 0, scale: 0.5, reduced } })
  const show = app as unknown as { move(from: number, to: number): Promise<void> }
  flushSync()
  // the layer mounts once its kind has loaded
  // (a canvas loads its decorations' drawing with it: give it time)
  await vi.waitFor(() => expect(draw.mock.calls.map((c) => c[0])).toContain(0), {
    timeout: 15000,
  })
  return { target, show, draw, app }
}

describe('the fly-through in a show', () => {
  it('the fly-through move replaces the slide transition: the planes show both slides, then the layer rests at the next stop', async () => {
    const { target, show, draw, app } = await shown(deck())
    const moving = show.move(0, 1)
    flushSync()
    // mid-move: the stops' contents laid out by the kind's planes over the fly-through
    await vi.waitFor(() =>
      expect(target.querySelectorAll('[data-fly-through-plane]').length).toBeGreaterThan(0),
    )
    await moving
    flushSync()
    expect(target.querySelector('[data-fly-through-plane]')).toBeNull()
    const ts = draw.mock.calls.map((c) => c[0] as number)
    expect(ts.some((t) => t > 0 && t < 1)).toBe(true)
    expect(ts.at(-1)).toBe(1)
    void unmount(app)
  })

  it('a jump in the show plays one move on the jump view', async () => {
    const doc = deck()
    doc.flyThrough = {
      kind: 'model',
      src: 'data:model/gltf-binary;base64,AAAA',
      bounds: { center: [0, 0, 0], radius: 1 },
      stops: Object.fromEntries(doc.pages.map((p) => [p.id, { duration: 300 }])),
    }
    const { target, show, draw, app } = await shown(doc)
    const moving = show.move(0, 2)
    flushSync()
    // the slides cross-fade from the first to the third: the second never shows
    await vi.waitFor(() =>
      expect(target.querySelectorAll('[data-fly-through-plane]').length).toBeGreaterThan(0),
    )
    const planes = [...target.querySelectorAll('[data-fly-through-plane]')].map((p) =>
      p.getAttribute('data-fly-through-plane'),
    )
    expect(planes).not.toContain('1')
    await moving
    const jumps = draw.mock.calls
      .filter((c) => c[2])
      .map((c) => (c[2] as { jump?: { to: number } }).jump?.to)
    expect(jumps.length).toBeGreaterThan(0)
    expect(new Set(jumps)).toEqual(new Set([2]))
    void unmount(app)
  })

  it('the show draws the other boards in view at rest, revealing by the camera', async () => {
    const doc = deck()
    const [a, b, c] = doc.pages
    b!.elements = [
      { ...createText({ text: 'Title' }), role: 'title' },
      { ...createText({ text: 'Body' }), opacity: 1 },
    ]
    doc.flyThrough = {
      kind: 'canvas',
      // the first stop is a camera stop: the overview of the two boards, side by side
      stops: { [a!.id]: { camera: true, duration: 300 }, [b!.id]: { reveal: true } },
      boards: { [b!.id]: { x: 960, y: 540 }, [c!.id]: { x: 2880, y: 540 } },
    }
    const { target, app } = await shown(doc)
    flushSync()
    await vi.waitFor(() =>
      expect(
        [...target.querySelectorAll('[data-fly-through-plane]')].map((p) =>
          p.getAttribute('data-fly-through-plane'),
        ),
      ).toEqual(expect.arrayContaining(['1', '2'])),
    )
    // far from b, its body is hidden and its title stays
    const plane = target.querySelector('[data-fly-through-plane="1"]')!
    const opacities = [...plane.querySelectorAll<HTMLElement>('[data-el-id]')].map(
      (n) => n.style.opacity,
    )
    expect(opacities).toEqual(['1', '0'])
    void unmount(app)
  })

  it('reduced motion cuts: no planes, the layer at the arriving stop at once', async () => {
    const { target, show, draw, app } = await shown(deck(), true)
    await show.move(0, 2)
    flushSync()
    expect(target.querySelector('[data-fly-through-plane]')).toBeNull()
    expect(draw.mock.calls.map((c) => c[0])).not.toContainEqual(expect.closeTo(1, 0))
    // drawn at rest at the arriving stop, never as moving (the backdrop's `moving` flag)
    expect(draw).toHaveBeenLastCalledWith(2, false)
    expect(draw.mock.calls.some((c) => c[1] === true)).toBe(false)
    void unmount(app)
  })
})

it('flat slides play their own transition while the world moves', async () => {
  const { default: PresentMode } = await import('../dialogs/PresentMode.svelte')
  const { editor } = await import('../../store/editorStore.svelte')
  const doc = deck()
  doc.flyThrough!.slides = 'flat'
  doc.pages[1]!.transition = { effect: 'dissolve', duration: 400 }
  doc.motion = { policy: 'always' }
  editor.loadDoc(doc)
  ui.presenting = true
  const target = document.body.appendChild(document.createElement('div'))
  const app = mount(PresentMode, { target })
  try {
    const scenery = await vi.waitFor(
      () => {
        const lane = target.querySelector('[data-fly-through-strip] [data-layer="near"]')
        expect(lane?.getAttribute('transform')).toBe('translate(0 0)')
        return lane!
      },
      { timeout: 15000 },
    )
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    const slide = target.querySelector<HTMLElement>('.artboard-tr')!
    expect(slide.textContent).toContain('Slide 2')
    expect(slide.style.animation).toContain('400ms')
    expect(slide.style.visibility).not.toBe('hidden')
    await vi.waitFor(() => expect(scenery.getAttribute('transform')).not.toBe('translate(0 0)'))
    expect(target.querySelector('[data-fly-through-plane]')).toBeNull()
  } finally {
    await unmount(app)
    ui.presenting = false
  }
})
