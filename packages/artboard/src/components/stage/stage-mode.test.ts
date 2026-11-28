// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Stage mode in the mounted editor (docs/spec/slides-stage.md, 4.1, 4.5 and 8, Editor): the
// status bar's Stage toggle, the kind chooser, the ribbon's markers, gaps and transition
// chips, one undo step per edit, the locked slide, and Preview transition.
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createPage, createShape } from '../../utils/factory'
import type { ArtboardDocument, Page } from '../../types'
import type { Stage } from '../../types-stage'
import { stageOf } from '../../stage/edit'
import { ui } from '../uiState.svelte'
import { closeEditor, cmd, openEditor, pointer, stubBrowser } from '../test-editor'
import { stageView } from './state.svelte'

beforeAll(async () => {
  stubBrowser()
  // Stage mode loads with import(): load it once up front, so a busy machine's first
  // transform of it does not eat the first test's wait
  await import('./index')
}, 120_000)
afterEach(() => {
  ui.stage = false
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
/** wait until `selector` is in the document (Stage mode loads with import()) */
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

/** a deck of `pages` (with `stage`), opened at slide 1 */
async function openDeck(pages: Page[], stage?: Stage) {
  await openEditor([], { kind: 'deck', width: W, height: H })
  editor.loadDoc({ ...editor.doc, pages, ...(stage ? { stage } : {}) } as ArtboardDocument)
  flushSync()
}

async function enterStage() {
  cmd('panel.status.stage')!.click()
  await shown('[data-stage-mode]')
  await settle()
}

const strip = (stops: Stage['stops'] = {}): Stage => ({ kind: 'strip', theme: 'meadow', stops })

describe('the Stage toggle', () => {
  it('the Stage toggle shows for decks, videos and website pages only', async () => {
    for (const [kind, has] of [
      ['deck', true],
      ['site', true],
      ['design', false],
      ['video', true],
      ['app', false],
    ] as const) {
      await openEditor([], { kind })
      expect(!!cmd('panel.status.stage'), kind).toBe(has)
    }
  })

  it('Stage switches between Page mode and Stage mode', async () => {
    await openDeck([page('a'), page('b')], strip())
    expect(document.querySelector('[data-stage-mode]')).toBeNull()
    await enterStage()
    expect(ui.stage).toBe(true)
    expect(cmd('panel.status.stage')!.getAttribute('class')).toContain('active')
    // the ribbon takes the speaker notes' place, the surface covers the canvas
    expect(document.querySelector('[data-stage-ribbon]')).not.toBeNull()
    expect(document.querySelector('.notes-pane')).toBeNull()
    expect(document.querySelector('.canvas-area [data-stage-canvas]')).not.toBeNull()
    // the toggle again: Page mode
    cmd('panel.status.stage')!.click()
    flushSync()
    expect(ui.stage).toBe(false)
    expect(document.querySelector('[data-stage-mode]')).toBeNull()
    expect(document.querySelector('.notes-pane')).not.toBeNull()
    // Done
    await enterStage()
    cmd('stage.done')!.click()
    flushSync()
    expect(ui.stage).toBe(false)
    // Escape
    await enterStage()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(ui.stage).toBe(false)
  })
})

describe('Stage mode in a video', () => {
  it('Stage is offered on a video', async () => {
    await openEditor([], { kind: 'video', width: W, height: H })
    editor.loadDoc({ ...editor.doc, pages: [page('a'), page('b')] } as ArtboardDocument)
    flushSync()
    await enterStage()
    // the same chooser as a deck's; a choice sets the video's own stage, one undo step
    const before = editor.past.length
    document.querySelector<HTMLElement>('[data-stage-kind="road"]')!.click()
    await shown('[data-stage-panel="road"]')
    expect(editor.doc.stage).toEqual({ kind: 'road', theme: 'neon' })
    expect(editor.past.length).toBe(before + 1)
    // the ribbon has a marker per scene; the timeline keeps its place
    await shown('[data-stage-ribbon]')
    expect(document.querySelectorAll('[data-stage-marker]').length).toBe(2)
  })
})

describe('the kind chooser', () => {
  it('a deck without a stage offers every kind', async () => {
    await openDeck([page('a'), page('b')])
    await enterStage()
    const kinds = [...document.querySelectorAll<HTMLElement>('[data-stage-kind]')].map(
      (b) => b.dataset.stageKind,
    )
    expect(kinds).toEqual(['strip', 'model', 'road', 'space', 'canvas', 'fixed', 'none'])
    // a choice sets the kind's default stage, one undo step
    const before = editor.past.length
    document.querySelector<HTMLElement>('[data-stage-kind="road"]')!.click()
    await shown('[data-stage-panel="road"]')
    expect(editor.doc.stage).toEqual({ kind: 'road', theme: 'neon' })
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    await shown('[data-stage-kind="strip"]')
    document.querySelector<HTMLElement>('[data-stage-kind="strip"]')!.click()
    await shown('[data-stage-panel="strip"]')
    expect(editor.doc.stage).toEqual({ kind: 'strip', theme: 'meadow' })
    editor.undo()
    // the 3D object waits for its model: its panel shows, no stage yet
    await shown('[data-stage-kind="model"]')
    document.querySelector<HTMLElement>('[data-stage-kind="model"]')!.click()
    await shown('[data-stage-panel="model"]')
    expect(editor.doc.stage).toBeUndefined()
    // None: back to Page mode, nothing set
    ui.stage = false
    flushSync()
    await enterStage()
    document.querySelector<HTMLElement>('[data-stage-kind="none"]')!.click()
    flushSync()
    expect(ui.stage).toBe(false)
    expect(editor.doc.stage).toBeUndefined()
  })
})

describe('the ribbon', () => {
  it('the ribbon shows a marker per slide and dragging between two sets the gap', async () => {
    // a hidden slide is no stop; the markers keep the rail's numbers
    await openDeck([page('a'), page('h', { hidden: true }), page('b'), page('c')], strip())
    await enterStage()
    const markers = [...document.querySelectorAll<HTMLElement>('[data-stage-marker]')]
    expect(markers.map((m) => m.dataset.stageMarker)).toEqual(['a', 'b', 'c'])
    expect(markers.map((m) => m.textContent!.trim())).toEqual(['1', '3', '4'])
    expect(markers[0]!.getAttribute('aria-current')).toBe('step')
    // a chip per move, showing the arriving stop's duration
    const chips = [...document.querySelectorAll<HTMLElement>('[data-stage-chip]')]
    expect(chips.map((c) => c.dataset.stageChip)).toEqual(['b', 'c'])
    expect(chips[0]!.textContent).toContain('1.6')
    // the space before stop b: 120 px a frame width, so 60 px more is half a frame more
    const space = document.querySelector<HTMLElement>('[data-stage-space="1"]')!
    const before = editor.past.length
    pointer(space, 'pointerdown', 100, 80)
    pointer(space, 'pointermove', 130, 80)
    pointer(space, 'pointermove', 160, 80)
    pointer(space, 'pointerup', 160, 80)
    expect(stageOf(editor.doc)!.stops!.b!.gap).toBe(W * 1.5)
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(stageOf(editor.doc)!.stops!.b?.gap).toBeUndefined()
    // a click on a marker goes to its slide
    document.querySelector<HTMLElement>('[data-stage-marker="c"]')!.click()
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
      d.pages[0]!.stage = strip()
    })
    await enterStage()
    expect(document.querySelector('[data-stage-mode]')!.textContent).toContain(
      'Sections are the stops',
    )
    const markers = [...document.querySelectorAll<HTMLElement>('[data-stage-marker]')]
    expect(markers.map((m) => m.dataset.stageMarker)).toEqual(['s1', 's2', 's3'])
    document.querySelector<HTMLElement>('[data-stage-marker="s2"]')!.click()
    flushSync()
    expect(stageView.section).toBe('s2')
    expect(document.querySelector('[data-stage-marker="s2"]')!.getAttribute('aria-current')).toBe(
      'step',
    )
    // the stage is the page's, and the panel edits it
    await shown(`[data-stage-panel="strip"][data-page="${pageId}"][data-stop="s2"]`)
  })
})

describe('edits', () => {
  it('a stage edit is one undo step', async () => {
    await openDeck([page('a'), page('b')], {
      kind: 'model',
      src: '',
      bounds: { center: [0, 0, 0], radius: 1 },
    })
    await enterStage()
    const chip = document.querySelector<HTMLElement>('[data-stage-chip="b"]')!
    expect(chip.textContent).toContain('Straight')
    chip.click()
    await shown('[data-stage-transition="b"]')
    // the duration, in seconds
    let before = editor.past.length
    const field = cmd<HTMLInputElement>('stage.transition.duration')!
    field.value = '2.5'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(stageOf(editor.doc)!.stops!.b!.duration).toBe(2500)
    expect(editor.past.length).toBe(before + 1)
    // the ease
    before = editor.past.length
    const ease = document.querySelector<HTMLSelectElement>('[data-stage-ease]')!
    ease.value = 'overshoot'
    ease.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(stageOf(editor.doc)!.stops!.b!.ease).toBe('overshoot')
    expect(editor.past.length).toBe(before + 1)
    // a model's motion
    before = editor.past.length
    const spin = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-stage-transition] .segment'),
    ].find((b) => b.textContent!.trim() === 'Spin 360')!
    spin.click()
    flushSync()
    expect(stageOf(editor.doc)!.stops!.b!.motion).toBe('spin')
    expect(editor.past.length).toBe(before + 1)
    editor.undo()
    expect(stageOf(editor.doc)!.stops!.b!.motion).toBeUndefined()
  })

  it('the Zoom reveal checkbox sets the stop reveal in one undo step', async () => {
    await openDeck([page('a'), page('b')], strip())
    await enterStage()
    // the first stop has it too (it has no transition chip)
    const box = await shown('[data-stage-reveal="a"]')
    const before = editor.past.length
    ;(box as HTMLInputElement).click()
    flushSync()
    expect(stageOf(editor.doc)!.stops!.a!.reveal).toBe(true)
    expect(editor.past.length).toBe(before + 1)
    ;(document.querySelector('[data-stage-reveal="a"]') as HTMLInputElement).click()
    flushSync()
    expect(stageOf(editor.doc)!.stops!.a!.reveal).toBeUndefined()
  })

  it('in Page mode the stage is locked and a click goes through to the page', async () => {
    const shape = createShape({ id: 'box', shapeId: 'rect', x: 10, y: 10, width: 200, height: 200 })
    await openEditor([shape], { kind: 'deck', width: W, height: H })
    editor.mapDocument((d) => {
      d.stage = strip()
    })
    flushSync()
    // Page mode: nothing of Stage mode is over the page; a click selects as ever
    expect(document.querySelector('[data-stage-canvas]')).toBeNull()
    const node = document.querySelector<HTMLElement>('[data-el-id="box"]')!
    pointer(node, 'pointerdown', 50, 50)
    pointer(node, 'pointerup', 50, 50)
    expect(editor.selection).toEqual(['box'])
    editor.select([])
    // Stage mode: the slide's elements are locked under the stage's surface
    await enterStage()
    const surface = document.querySelector<HTMLElement>('[data-stage-canvas]')!
    pointer(surface, 'pointerdown', 50, 50)
    pointer(surface, 'pointerup', 50, 50)
    expect(editor.selection).toEqual([])
  })
})

describe('Preview transition', () => {
  it('Preview transition plays the move to the next slide and gives the canvas back', async () => {
    await openDeck([page('a'), page('b')], strip({ b: { duration: 300 } }))
    await enterStage()
    const button = cmd<HTMLButtonElement>('stage.preview')!
    expect(button.disabled).toBe(false)
    button.click()
    flushSync()
    // the move plays over the canvas: both slides' pages laid out by the kind's planes
    const preview = await shown('[data-stage-preview]')
    await vi.waitFor(() => {
      flushSync()
      expect(preview.querySelectorAll('[data-stage-plane]').length).toBe(2)
    })
    // then the canvas comes back, at the same slide, still in Stage mode
    await vi.waitFor(
      () => {
        flushSync()
        expect(document.querySelector('[data-stage-preview]')).toBeNull()
      },
      { timeout: 5_000 },
    )
    expect(stageView.previewing).toBeNull()
    expect(editor.page.id).toBe('a')
    expect(ui.stage).toBe(true)
    // Escape stops a preview and stays in Stage mode
    cmd<HTMLButtonElement>('stage.preview')!.click()
    await shown('[data-stage-preview]')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(document.querySelector('[data-stage-preview]')).toBeNull()
    expect(ui.stage).toBe(true)
    // the last slide has no next move
    editor.setPageIndex(1)
    flushSync()
    expect(cmd<HTMLButtonElement>('stage.preview')!.disabled).toBe(true)
  })
})
