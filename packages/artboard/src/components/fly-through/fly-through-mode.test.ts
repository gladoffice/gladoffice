// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Fly-through mode in the mounted editor (docs/spec/fly-through.md, 4.1, 4.5 and 8, Editor): the
// status bar's Fly-through toggle, the kind chooser, the ribbon's markers, gaps and transition
// chips, one undo step per edit, the locked slide, and Preview transition.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createPage, createShape } from '../../utils/factory'
import type { ArtboardDocument, Page } from '../../types'
import type { FlyThrough, StripFlyThrough } from '../../types-fly-through'
import { themeLayers } from '../../fly-through/layers/presets'
import { stripTheme, themeAssetIds } from '../../fly-through/strip/themes'
import { flyThroughOf } from '../../fly-through/edit'
import { ui } from '../uiState.svelte'
import { closeEditor, cmd, openEditor, pointer, stubBrowser } from '../test-editor'
import { flyThroughView } from './state.svelte'
import { pick, rows } from '../../../tests/select'

/** every library asset, as the platformer's panel reads it here */
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
/** a model file as core reads it; the 3D model's picker only needs its src and bounds */
const MODEL = {
  src: 'data:model/gltf-binary;base64,Z2xURg==',
  bounds: { center: [0, 0, 0], radius: 1 },
}
vi.mock('../../model3d/insert', () => ({ readModelFile: async () => MODEL }))
vi.mock('./strip/library', () => ({
  readAsset: async () => SVG,
  libraryAssets: async () => [],
  searchPieces: async () => [],
}))

beforeAll(async () => {
  stubBrowser()
  // Fly-through mode loads with import(): load it once up front, so a busy machine's first
  // transform of it does not eat the first test's wait
  await import('./index')
  // and the stills' pictures (load-art.ts), whose import a last still could start as the file
  // ends: its loading then failed after the environment was gone (ci.yml burn-ins, 2026-12-20)
  await Promise.all([
    import('../../fly-through/canvas/paint'),
    import('../../fly-through/canvas/art'),
  ])
}, 120_000)
afterEach(() => {
  ui.flyThrough = false
  flushSync()
  closeEditor()
})

const W = 1280
const H = 720

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    flushSync()
    await new Promise((r) => setTimeout(r))
  }
  flushSync()
}
/** the visible label a Select's trigger points at (`aria-labelledby`) */
const labelOf = (trigger: Element) =>
  document.getElementById(trigger.getAttribute('aria-labelledby')!)?.textContent?.trim()
/** wait until `selector` is in the document (Fly-through mode loads with import()) */
const shown = (selector: string) =>
  vi.waitFor(
    () => {
      flushSync()
      const node = document.querySelector<HTMLElement>(selector)
      if (!node) throw new Error(`${selector} not shown`)
      return node
    },
    { timeout: 10_000 },
  )

const page = (id: string, more: Partial<Page> = {}): Page => ({ ...createPage(), id, ...more })

/** a deck of `pages` (with `fly-through`), opened at slide 1 */
async function openDeck(pages: Page[], flyThrough?: FlyThrough) {
  await openEditor([], { kind: 'deck', width: W, height: H })
  editor.loadDoc({
    ...editor.doc,
    pages,
    ...(flyThrough ? { flyThrough } : {}),
  } as ArtboardDocument)
  flushSync()
}

async function enterFlyThrough() {
  cmd('panel.status.fly-through')!.click()
  await shown('[data-fly-through-mode]')
  await settle()
}

const strip = (stops: FlyThrough['stops'] = {}): FlyThrough => ({
  kind: 'strip',
  theme: 'meadow',
  stops,
})

describe('the Fly-through toggle', () => {
  it('the Fly-through toggle shows for decks, videos and website pages only', async () => {
    for (const [kind, has] of [
      ['deck', true],
      ['site', true],
      ['design', false],
      ['video', true],
      ['app', false],
    ] as const) {
      await openEditor([], { kind })
      expect(!!cmd('panel.status.fly-through'), kind).toBe(has)
    }
  })

  it('Fly-through switches between Page mode and Fly-through mode', async () => {
    await openDeck([page('a'), page('b')], strip())
    expect(document.querySelector('[data-fly-through-mode]')).toBeNull()
    await enterFlyThrough()
    expect(ui.flyThrough).toBe(true)
    expect(cmd('panel.status.fly-through')!.getAttribute('class')).toContain('active')
    // the ribbon takes the speaker notes' place, the surface covers the canvas
    expect(document.querySelector('[data-fly-through-ribbon]')).not.toBeNull()
    expect(document.querySelector('.notes-pane')).toBeNull()
    expect(document.querySelector('.canvas-area [data-fly-through-canvas]')).not.toBeNull()
    // the toggle again: Page mode
    cmd('panel.status.fly-through')!.click()
    flushSync()
    expect(ui.flyThrough).toBe(false)
    expect(document.querySelector('[data-fly-through-mode]')).toBeNull()
    expect(document.querySelector('.notes-pane')).not.toBeNull()
    // Done
    await enterFlyThrough()
    cmd('fly-through.done')!.click()
    flushSync()
    expect(ui.flyThrough).toBe(false)
    // Escape
    await enterFlyThrough()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(ui.flyThrough).toBe(false)
  })
})

describe('the 3D space view toggle', () => {
  it('Orbit view and View from stop switch the canvas view without editing the deck', async () => {
    await openDeck([page('a'), page('b')], { kind: 'space', stops: {} })
    flyThroughView.spaceView = 'stop'
    await enterFlyThrough()
    const toggle = await shown('.space-view-toggle')
    const before = editor.past.length
    expect(toggle.textContent!.trim()).toBe('Orbit view')
    toggle.click()
    flushSync()
    expect(flyThroughView.spaceView).toBe('orbit')
    expect(document.querySelector('.space-view-toggle')!.textContent!.trim()).toBe('View from stop')
    document.querySelector<HTMLElement>('.space-view-toggle')!.click()
    flushSync()
    expect(flyThroughView.spaceView).toBe('stop')
    expect(editor.past.length).toBe(before)
  })
})

describe('Fly-through mode in a video', () => {
  it('Fly-through is offered on a video', async () => {
    await openEditor([], { kind: 'video', width: W, height: H })
    editor.loadDoc({ ...editor.doc, pages: [page('a'), page('b')] } as ArtboardDocument)
    flushSync()
    await enterFlyThrough()
    // the same chooser as a deck's; a choice sets the video's own fly-through, one undo step
    const before = editor.past.length
    document.querySelector<HTMLElement>('[data-fly-through-kind="road"]')!.click()
    await shown('[data-fly-through-panel="road"]')
    expect(editor.doc.flyThrough).toEqual({ kind: 'road', theme: 'neon' })
    expect(editor.past.length).toBe(before + 1)
    expect(document.querySelector<HTMLButtonElement>('[data-fly-through-slides]')?.value).toBe(
      'scene',
    )
    // the ribbon has a marker per scene; the timeline keeps its place
    await shown('[data-fly-through-ribbon]')
    expect(document.querySelectorAll('[data-fly-through-marker]').length).toBe(2)
  })
})

describe('the kind chooser', () => {
  it('a deck without a fly-through offers every kind', async () => {
    await openDeck([page('a'), page('b')])
    await enterFlyThrough()
    const kinds = [...document.querySelectorAll<HTMLElement>('[data-fly-through-kind]')].map(
      (b) => b.dataset.flyThroughKind,
    )
    expect(kinds).toEqual(['strip', 'model', 'road', 'space', 'canvas', 'fixed', 'none'])
    // a choice sets the kind's default fly-through, one undo step
    const before = editor.past.length
    document.querySelector<HTMLElement>('[data-fly-through-kind="road"]')!.click()
    await shown('[data-fly-through-panel="road"]')
    expect(editor.doc.flyThrough).toEqual({ kind: 'road', theme: 'neon' })
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    await shown('[data-fly-through-kind="strip"]')
    document.querySelector<HTMLElement>('[data-fly-through-kind="strip"]')!.click()
    await shown('[data-fly-through-panel="strip"]')
    // choosing Platformer sets the meadow theme with its pieces, layers and hero, one undo step
    const strip = editor.doc.flyThrough as StripFlyThrough
    expect(strip).toMatchObject({
      kind: 'strip',
      theme: 'meadow',
      hero: { asset: stripTheme('meadow').hero },
    })
    expect(strip.layers).toEqual(themeLayers(stripTheme('meadow')))
    for (const id of themeAssetIds(stripTheme('meadow'))) expect(strip.assets?.[id], id).toBe(SVG)
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    // the 3D model waits for its model: its panel shows, no fly-through yet
    await shown('[data-fly-through-kind="model"]')
    document.querySelector<HTMLElement>('[data-fly-through-kind="model"]')!.click()
    await shown('[data-fly-through-panel="model"]')
    expect(editor.doc.flyThrough).toBeUndefined()
    // None: back to Page mode, nothing set
    ui.flyThrough = false
    flushSync()
    await enterFlyThrough()
    document.querySelector<HTMLElement>('[data-fly-through-kind="none"]')!.click()
    flushSync()
    expect(ui.flyThrough).toBe(false)
    expect(editor.doc.flyThrough).toBeUndefined()
  })

  it("picking the 3D model fly-through's model on a deck without a fly-through sets it, one undo step", async () => {
    await openDeck([page('a'), page('b')])
    await enterFlyThrough()
    await shown('[data-fly-through-kind="model"]')
    document.querySelector<HTMLElement>('[data-fly-through-kind="model"]')!.click()
    await shown('[data-fly-through-panel="model"]')
    const before = editor.past.length
    const input = document.querySelector<HTMLInputElement>(
      '[data-fly-through-panel="model"] input[type="file"]',
    )!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([new Uint8Array([1])], 'cube.glb')],
    })
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect(editor.doc.flyThrough).toBeDefined())
    expect(editor.doc.flyThrough).toEqual({ kind: 'model', ...MODEL, name: 'cube', stops: {} })
    expect(editor.past.length).toBe(before + 1)
    await shown('[data-fly-through-model-name]')
    editor.undo()
    expect(editor.doc.flyThrough).toBeUndefined()
  })
})

describe('the ribbon', () => {
  it('the ribbon shows a marker per slide and dragging between two sets the gap', async () => {
    // a hidden slide is no stop; the markers keep the rail's numbers
    await openDeck([page('a'), page('h', { hidden: true }), page('b'), page('c')], strip())
    await enterFlyThrough()
    const markers = [...document.querySelectorAll<HTMLElement>('[data-fly-through-marker]')]
    expect(markers.map((m) => m.dataset.flyThroughMarker)).toEqual(['a', 'b', 'c'])
    expect(markers.map((m) => m.textContent!.trim())).toEqual(['1', '3', '4'])
    expect(markers[0]!.getAttribute('aria-current')).toBe('step')
    // a chip per move, showing the arriving stop's duration
    const chips = [...document.querySelectorAll<HTMLElement>('[data-fly-through-chip]')]
    expect(chips.map((c) => c.dataset.flyThroughChip)).toEqual(['b', 'c'])
    expect(chips[0]!.textContent).toContain('1.6')
    // the space before stop b: 120 px a frame width, so 60 px more is half a frame more
    const space = document.querySelector<HTMLElement>('[data-fly-through-space="1"]')!
    const before = editor.past.length
    pointer(space, 'pointerdown', 100, 80)
    pointer(space, 'pointermove', 130, 80)
    pointer(space, 'pointermove', 160, 80)
    pointer(space, 'pointerup', 160, 80)
    expect(flyThroughOf(editor.doc)!.stops!.b!.gap).toBe(W * 1.5)
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(flyThroughOf(editor.doc)!.stops!.b?.gap).toBeUndefined()
    // a click on a marker goes to its slide
    document.querySelector<HTMLElement>('[data-fly-through-marker="c"]')!.click()
    flushSync()
    expect(editor.page.id).toBe('c')
  })

  it('a website page’s sections are its stops', async () => {
    const section = (id: string, y: number) =>
      createShape({ id, shapeId: 'rect', x: 0, y, width: W, height: 600, role: 'section' })
    await openEditor([section('s2', 600), section('s1', 0), section('s3', 1200)], {
      kind: 'site',
      width: W,
      height: H,
    })
    const pageId = editor.page.id
    editor.mapDocument((d) => {
      d.pages[0]!.flyThrough = strip()
    })
    await enterFlyThrough()
    const select = await shown('[data-fly-through-slides]')
    expect(labelOf(select)).toMatch(/^Sections/)
    expect(document.querySelector('[data-fly-through-mode]')!.textContent).toContain(
      'Sections are the stops',
    )
    const markers = [...document.querySelectorAll<HTMLElement>('[data-fly-through-marker]')]
    expect(markers.map((m) => m.dataset.flyThroughMarker)).toEqual(['s1', 's2', 's3'])
    document.querySelector<HTMLElement>('[data-fly-through-marker="s2"]')!.click()
    flushSync()
    expect(flyThroughView.section).toBe('s2')
    expect(
      document.querySelector('[data-fly-through-marker="s2"]')!.getAttribute('aria-current'),
    ).toBe('step')
    // the fly-through is the page's, and the panel edits it
    await shown(`[data-fly-through-panel="strip"][data-page="${pageId}"][data-stop="s2"]`)
  })
})

describe('edits', () => {
  it('a fly-through edit is one undo step', async () => {
    await openDeck([page('a'), page('b')], {
      kind: 'model',
      src: '',
      bounds: { center: [0, 0, 0], radius: 1 },
    })
    await enterFlyThrough()
    const chip = document.querySelector<HTMLElement>('[data-fly-through-chip="b"]')!
    expect(chip.textContent).toContain('Straight')
    chip.click()
    await shown('[data-fly-through-transition="b"]')
    // the duration, in seconds
    let before = editor.past.length
    const field = cmd<HTMLInputElement>('fly-through.transition.duration')!
    field.value = '2.5'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(flyThroughOf(editor.doc)!.stops!.b!.duration).toBe(2500)
    expect(editor.past.length).toBe(before + 1)
    // the ease
    before = editor.past.length
    pick(document.querySelector('[data-fly-through-ease]')!, 'overshoot')
    expect(flyThroughOf(editor.doc)!.stops!.b!.ease).toBe('overshoot')
    expect(editor.past.length).toBe(before + 1)
    // a model's motion
    before = editor.past.length
    const spin = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-fly-through-transition] .segment'),
    ].find((b) => b.textContent!.trim() === 'Spin 360')!
    spin.click()
    flushSync()
    expect(flyThroughOf(editor.doc)!.stops!.b!.motion).toBe('spin')
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(flyThroughOf(editor.doc)!.stops!.b!.motion).toBeUndefined()
  })

  it('the Zoom reveal checkbox sets the stop reveal in one undo step', async () => {
    await openDeck([page('a'), page('b')], strip())
    await enterFlyThrough()
    // the first stop has it too (it has no transition chip)
    const box = await shown('[data-fly-through-reveal="a"]')
    const before = editor.past.length
    ;(box as HTMLInputElement).click()
    flushSync()
    expect(flyThroughOf(editor.doc)!.stops!.a!.reveal).toBe(true)
    expect(editor.past.length).toBe(before + 1)
    ;(document.querySelector('[data-fly-through-reveal="a"]') as HTMLInputElement).click()
    flushSync()
    expect(flyThroughOf(editor.doc)!.stops!.a!.reveal).toBeUndefined()
  })

  it('in Page mode the fly-through is locked and a click goes through to the page', async () => {
    const shape = createShape({ id: 'box', shapeId: 'rect', x: 10, y: 10, width: 200, height: 200 })
    await openEditor([shape], { kind: 'deck', width: W, height: H })
    editor.mapDocument((d) => {
      d.flyThrough = strip()
    })
    flushSync()
    // Page mode: nothing of Fly-through mode is over the page; a click selects as ever
    expect(document.querySelector('[data-fly-through-canvas]')).toBeNull()
    const node = document.querySelector<HTMLElement>('[data-el-id="box"]')!
    pointer(node, 'pointerdown', 50, 50)
    pointer(node, 'pointerup', 50, 50)
    expect(editor.selection).toEqual(['box'])
    editor.select([])
    // Fly-through mode: the slide's elements are locked under the fly-through's surface
    await enterFlyThrough()
    const surface = document.querySelector<HTMLElement>('[data-fly-through-canvas]')!
    pointer(surface, 'pointerdown', 50, 50)
    pointer(surface, 'pointerup', 50, 50)
    expect(editor.selection).toEqual([])
  })
})

describe('Preview transition', () => {
  it('Preview transition plays the move to the next slide and gives the canvas back', async () => {
    await openDeck([page('a'), page('b')], strip({ b: { duration: 300 } }))
    await enterFlyThrough()
    const button = cmd<HTMLButtonElement>('fly-through.preview')!
    expect(button.disabled).toBe(false)
    button.click()
    flushSync()
    // the move plays over the canvas: both slides' pages laid out by the kind's planes
    const preview = await shown('[data-fly-through-preview]')
    await vi.waitFor(() => {
      flushSync()
      expect(preview.querySelectorAll('[data-fly-through-plane]').length).toBe(2)
    })
    // then the canvas comes back, at the same slide, still in Fly-through mode
    await vi.waitFor(
      () => {
        flushSync()
        expect(document.querySelector('[data-fly-through-preview]')).toBeNull()
      },
      { timeout: 5_000 },
    )
    expect(flyThroughView.previewing).toBeNull()
    expect(editor.page.id).toBe('a')
    expect(ui.flyThrough).toBe(true)
    // Escape stops a preview and stays in Fly-through mode
    cmd<HTMLButtonElement>('fly-through.preview')!.click()
    await shown('[data-fly-through-preview]')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(document.querySelector('[data-fly-through-preview]')).toBeNull()
    expect(ui.flyThrough).toBe(true)
    // the last slide has no next move
    editor.setPageIndex(1)
    flushSync()
    expect(cmd<HTMLButtonElement>('fly-through.preview')!.disabled).toBe(true)
  })
})

it('the Slides control sets slides in one undo step and offers no 2D canvas on a canvas kind', async () => {
  await openDeck([page('a'), page('b')], { kind: 'road', theme: 'night' })
  await enterFlyThrough()
  const select = (await shown('[data-fly-through-slides]')) as HTMLButtonElement
  expect(rows(select).map((option) => option.label)).toEqual([
    'In the scene',
    'On a 2D canvas',
    'Normal transitions',
  ])
  const past = editor.past.length
  pick(select, 'canvas')
  const map = await shown('[data-canvas-map]')
  expect(map.querySelectorAll('.map-world')).toHaveLength(1)
  expect(editor.doc.flyThrough).toMatchObject({ kind: 'road', slides: 'canvas' })
  expect(editor.past.length).toBe(past + 1)
  editor.undo()
  flushSync()
  expect(editor.doc.flyThrough?.slides).toBeUndefined()
  expect(select.value).toBe('scene')

  editor.mapDocument((d) => {
    d.flyThrough = { kind: 'canvas' }
  })
  flushSync()
  expect(rows(select).map((o) => o.value)).toEqual(['scene', 'flat'])
})

it('Preview transition plays a flat slide transition over the moving fly-through', async () => {
  const title = createShape({ id: 'next-content', x: 30, y: 40, width: 100, height: 60 })
  await openDeck(
    [
      page('a'),
      page('b', { elements: [title], transition: { effect: 'dissolve', duration: 600 } }),
    ],
    { ...strip({ b: { duration: 300 } }), slides: 'flat' },
  )
  await enterFlyThrough()
  cmd<HTMLButtonElement>('fly-through.preview')!.click()
  const content = await shown('[data-fly-through-preview] [data-el-id="next-content"]')
  const preview = content.closest('[data-fly-through-preview]')!
  expect(content.closest<HTMLElement>('.plane')?.style.animation).toContain('600ms')
  expect(preview.querySelector('[data-fly-through-plane]')).toBeNull()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect(editor.page.id).toBe('a')
  expect(document.querySelector('[data-fly-through-preview]')).toBeNull()
})

it('the Scenes control is offered on a video', async () => {
  await openEditor([], { kind: 'video', width: W, height: H })
  editor.mapDocument((doc) => {
    doc.flyThrough = strip()
  })
  await enterFlyThrough()
  const select = (await shown('[data-fly-through-slides]')) as HTMLButtonElement
  expect(labelOf(select)).toMatch(/^Scenes/)
  expect(rows(select).map((option) => option.value)).toEqual(['scene', 'canvas', 'flat'])
  pick(select, 'flat')
  expect(editor.doc.flyThrough?.slides).toBe('flat')
})
