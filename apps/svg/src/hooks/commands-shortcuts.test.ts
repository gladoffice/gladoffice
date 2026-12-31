// SPDX-License-Identifier: Apache-2.0
// Standard commands, navigation and the drawing-tool aids (docs/spec/svg-editor.md, Editing).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App.svelte'
import { makeProject, rect } from '../bones/testing'
import { loadLazyParts } from '../lazy-parts'
import { Editor } from '../store/editor.svelte'
import { enterMode } from '../store/mode'
import { clipboardEvent } from './test/app-testing'

// the layer menu and the shape handles load on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)

// The artboard is 800 × 600 and drawn at 800 × 600 client pixels from the page's corner,
// so a client point is the same artboard point.
beforeEach(() => {
  vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON: () => ({}),
  })
  for (const name of ['setPointerCapture', 'releasePointerCapture'] as const)
    Object.defineProperty(Element.prototype, name, { configurable: true, value: () => undefined })
  Object.defineProperty(Element.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => false,
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function setup(keyTarget?: HTMLElement) {
  const editor = new Editor(keyTarget ? { keyTarget } : {})
  const hidden = { ...rect('hidden', {}), visible: false }
  const locked = { ...rect('locked', {}), locked: true }
  editor.document.replaceProject(
    makeProject({
      bones: [],
      nodes: [rect('a', { x: 10, y: 10 }), rect('b', { x: 100, y: 100 }), hidden, locked],
    }),
    true,
  )
  enterMode(editor, 'design')
  const view = render(App, {
    props: { editor, onImportLottie: () => undefined },
    ...(keyTarget ? { target: keyTarget } : {}),
  })
  const viewport = view.container.querySelector<HTMLElement>('.canvas-viewport')!
  const key = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init })
    editor.keyTarget.dispatchEvent(event)
    flushSync()
    return event
  }
  const click = (x: number, y: number, target: Element = viewport) => {
    const init = { pointerId: 1, button: 0, clientX: x, clientY: y }
    fireEvent.pointerDown(target, init)
    fireEvent.pointerUp(viewport, init)
    flushSync()
  }
  const order = () => editor.document.project.rootIds
  return { editor, view, viewport, key, click, order }
}

// the whole editor mounts in each test: generous on a loaded machine
describe('standard commands', { timeout: 30_000 }, () => {
  it('a Russian layout selects all, cuts and undoes by the place of the key', () => {
    const { editor, key, order } = setup()
    const before = order()
    key({ key: 'ф', code: 'KeyA', ctrlKey: true })
    expect(editor.selection.selectedIds).toEqual(['a', 'b'])
    key({ key: 'ч', code: 'KeyX', ctrlKey: true })
    expect(order()).toEqual(['hidden', 'locked'])
    key({ key: 'я', code: 'KeyZ', ctrlKey: true })
    expect(order()).toEqual(before)
    key({ key: 'т', code: 'KeyN' })
    expect(editor.tool.active).toBe('node')
  })

  it('Ctrl+Z and Ctrl+Y act with the focus on a Select', () => {
    const target = document.body.appendChild(document.createElement('div'))
    const { editor, key, order } = setup(target)
    const before = order()
    editor.selection.select(['a'])
    key({ key: 'x', ctrlKey: true })
    const select = target.appendChild(document.createElement('button'))
    select.setAttribute('role', 'combobox')
    const on = (key: string) => {
      select.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
      flushSync()
    }
    on('z')
    expect(order()).toEqual(before)
    on('y')
    expect(order()).toEqual(['b', 'hidden', 'locked'])
  })

  it('Ctrl+] and Ctrl+Shift+[ change the stacking order', () => {
    const { editor, key, order } = setup()
    editor.selection.select(['a'])
    key({ key: ']', ctrlKey: true })
    expect(order()).toEqual(['b', 'a', 'hidden', 'locked'])
    key({ key: '}', ctrlKey: true, shiftKey: true })
    expect(order()).toEqual(['b', 'hidden', 'locked', 'a'])
    key({ key: '{', metaKey: true, shiftKey: true })
    expect(order()).toEqual(['a', 'b', 'hidden', 'locked'])
    editor.selection.select(['b'])
    key({ key: '[', ctrlKey: true })
    expect(order()).toEqual(['b', 'a', 'hidden', 'locked'])
    // each key is one undo step
    key({ key: 'z', ctrlKey: true })
    expect(order()).toEqual(['a', 'b', 'hidden', 'locked'])
    key({ key: 'z', ctrlKey: true })
    expect(order()).toEqual(['b', 'hidden', 'locked', 'a'])
    key({ key: 'y', ctrlKey: true })
    expect(order()).toEqual(['a', 'b', 'hidden', 'locked'])
  })

  it('the Edit menu has Cut, Select All and the stacking commands', () => {
    const { editor, view, order } = setup()
    editor.selection.select(['a'])
    view.getByRole('button', { name: 'Edit' }).click()
    flushSync()
    for (const name of ['Cut', 'Select All', 'Bring Forward', 'Send Backward', 'Send to Back'])
      expect(view.getByRole('menuitem', { name: new RegExp(name) })).toBeTruthy()
    view.getByRole('menuitem', { name: /Bring to Front/ }).click()
    flushSync()
    expect(order().at(-1)).toBe('a')
  })

  it('Ctrl+X cuts the selection', () => {
    const { editor, key } = setup()
    editor.selection.select(['b'])
    key({ key: 'x', ctrlKey: true })
    expect(editor.document.project.nodes.b).toBeUndefined()
    expect(editor.selection.selectedIds).toEqual([])
    expect(key({ key: 'v', ctrlKey: true }).defaultPrevented).toBe(false)
    clipboardEvent('paste', editor.keyTarget)
    expect(editor.selection.selectedIds).toHaveLength(1)
    key({ key: 'z', ctrlKey: true })
    key({ key: 'z', ctrlKey: true })
    expect(editor.document.project.nodes.b).toBeDefined()
  })

  it('Ctrl+A selects every visible unlocked top-level layer', () => {
    const { editor, key } = setup()
    const event = key({ key: 'a', ctrlKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(editor.selection.selectedIds).toEqual(['a', 'b'])
  })

  it('the arrow keys nudge the selection by 1 and by 10 with Shift', () => {
    const { editor, key } = setup()
    editor.selection.select(['a', 'locked'])
    key({ key: 'ArrowRight' })
    key({ key: 'ArrowDown', shiftKey: true })
    expect(editor.document.project.nodes.a.transform).toMatchObject({ x: 11, y: 20 })
    expect(editor.document.project.nodes.locked.transform).toMatchObject({ x: 0, y: 0 })
    key({ key: 'z', ctrlKey: true })
    expect(editor.document.project.nodes.a.transform).toMatchObject({ x: 11, y: 10 })
  })

  it('Ctrl+Y redoes', () => {
    const { editor, key } = setup()
    editor.selection.select(['a'])
    key({ key: 'ArrowLeft' })
    key({ key: 'z', ctrlKey: true })
    expect(editor.document.project.nodes.a.transform.x).toBe(10)
    key({ key: 'y', ctrlKey: true })
    expect(editor.document.project.nodes.a.transform.x).toBe(9)
  })
})

describe('context menu', { timeout: 30_000 }, () => {
  it('a right-click on a shape selects it and opens the layer menu', () => {
    const { editor, view, viewport, order } = setup()
    editor.selection.select(['b'])
    flushSync()
    const shape = viewport.querySelector('[data-node-id="a"]')!
    fireEvent.contextMenu(shape, { clientX: 20, clientY: 20 })
    flushSync()
    expect(editor.selection.selectedIds).toEqual(['a'])
    const menu = view.getByRole('menu')
    expect(menu.textContent).toContain('Duplicate')
    view.getByRole('menuitem', { name: 'Bring to Front' }).click()
    flushSync()
    expect(order().at(-1)).toBe('a')
    expect(view.queryByRole('menu')).toBeNull()
  })
})

describe('navigation', { timeout: 30_000 }, () => {
  it('the wheel pans and Ctrl+wheel zooms', () => {
    const { editor, viewport } = setup()
    editor.viewport.setViewport(1, 0, 0)
    fireEvent.wheel(viewport, { deltaY: 40 })
    expect(editor.viewport.panY).toBe(-40)
    fireEvent.wheel(viewport, { deltaY: 30, shiftKey: true })
    expect(editor.viewport.panX).toBe(-30)
    fireEvent.wheel(viewport, { deltaX: 5, deltaY: 0 })
    expect(editor.viewport.panX).toBe(-35)
    fireEvent.wheel(viewport, { deltaY: -100, ctrlKey: true })
    expect(editor.viewport.zoom).toBeGreaterThan(1)
  })

  it('Ctrl+0, Ctrl+Alt+0, Ctrl+Alt+1, Ctrl+1 and Ctrl+= set the zoom, by key code and wherever focus is in the editor', async () => {
    const root = document.body.appendChild(document.createElement('div'))
    const { editor, viewport } = setup(root)
    const key = (init: KeyboardEventInit, target: EventTarget = viewport) => {
      const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      target.dispatchEvent(event)
      flushSync()
      return event
    }
    // the zoom keys come with the zoom group, after the first open
    await vi.waitFor(() => {
      editor.viewport.setViewport(3, 0, 0)
      key({ key: '1', code: 'Digit1', ctrlKey: true, altKey: true })
      expect(editor.viewport.zoom).toBe(1)
    })
    editor.viewport.setViewport(2, 40, 20)
    key({ key: '1', code: 'Digit1', ctrlKey: true })
    expect(editor.viewport).toMatchObject({ zoom: 1, panX: 20, panY: 10 })
    expect(key({ key: '=', code: 'Equal', ctrlKey: true }).defaultPrevented).toBe(true)
    expect(editor.viewport.zoom).toBeCloseTo(1.25)
    // AZERTY's ) is the Minus key; the numeric keypad's + and −
    key({ key: ')', code: 'Minus', ctrlKey: true })
    expect(editor.viewport.zoom).toBeCloseTo(1)
    key({ key: '+', code: 'NumpadAdd', metaKey: true })
    expect(editor.viewport.zoom).toBeCloseTo(1.25)
    key({ key: '1', code: 'Digit1', ctrlKey: true, altKey: true })
    expect(editor.viewport.zoom).toBe(1)
    const fit = vi.fn((mode?: string) => ({
      zoom: mode === 'width' ? 0.75 : 0.5,
      panX: 0,
      panY: 0,
    }))
    editor.viewport.fitHandler = fit
    key({ key: '0', code: 'Digit0', ctrlKey: true })
    expect(fit).toHaveBeenLastCalledWith('page')
    expect(editor.viewport.zoom).toBe(0.5)
    key({ key: 'º', code: 'Digit0', ctrlKey: true, altKey: true })
    expect(fit).toHaveBeenLastCalledWith('width')
    expect(editor.viewport.zoom).toBe(0.75)
    // on nothing (the page's body) the keys are the editor's; a text field keeps them
    key({ key: '-', code: 'Minus', ctrlKey: true }, document.body)
    expect(editor.viewport.zoom).toBeCloseTo(0.6)
    const field = root.appendChild(document.createElement('input'))
    expect(key({ key: '=', code: 'Equal', ctrlKey: true }, field).defaultPrevented).toBe(false)
    expect(editor.viewport.zoom).toBeCloseTo(0.6)
  })

  it('the zoom group reads −, slider, +, percentage, Fit width and Fit width & height', async () => {
    const { editor, view } = setup()
    await vi.waitFor(() => expect(view.container.querySelector('[data-zoom-group]')).not.toBeNull())
    const group = view.container.querySelector<HTMLElement>('.zoom-controls [data-zoom-group]')!
    // Hand and Zoom come first (editors.md, View tools)
    const controls = [
      ...group.querySelectorAll<HTMLElement>('button:not([data-view-tool]), [role="slider"]'),
    ]
    expect(
      [...group.querySelectorAll<HTMLElement>('[data-view-tool]')].map((c) => c.dataset.viewTool),
    ).toEqual(['hand', 'zoom'])
    expect(controls.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Zoom out',
      'Zoom',
      'Zoom in',
      expect.stringMatching(/^Zoom level \d+%$/),
      'Fit width',
      'Fit width & height',
    ])
    // the slider spans 10–800 % with 100 % at its centre
    expect(controls[1]!.getAttribute('aria-valuemin')).toBe('10')
    expect(controls[1]!.getAttribute('aria-valuemax')).toBe('800')
    expect(controls[4]!.title).toMatch(/^Fit width \((Ctrl\+Alt\+0|⌥⌘0)\)$/)
    editor.viewport.setViewport(1, 0, 0)
    flushSync()
    const percent = () => group.querySelector('[data-zoom-percent]')!.textContent!.trim()
    controls[2]!.click()
    flushSync()
    expect(percent()).toBe('125%')
    controls[0]!.click()
    flushSync()
    expect(percent()).toBe('100%')
    const fit = vi.fn((mode?: string) => ({ zoom: mode === 'width' ? 1.5 : 0.5, panX: 0, panY: 0 }))
    editor.viewport.fitHandler = fit
    controls[4]!.click()
    expect(fit).toHaveBeenLastCalledWith('width')
    expect(editor.viewport.zoom).toBe(1.5)
    controls[5]!.click()
    expect(fit).toHaveBeenLastCalledWith('page')
    expect(editor.viewport.zoom).toBe(0.5)
    // the percentage takes a typed zoom, within 10–800 %
    ;(group.querySelector('[data-zoom-percent]') as HTMLElement).click()
    await vi.waitFor(() => expect(group.querySelector('[data-zoom-percent-field]')).not.toBeNull())
    const input = group.querySelector<HTMLInputElement>('[data-zoom-percent-field]')!
    input.value = '2000'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(editor.viewport.zoom).toBe(8)
  })
})

describe('drawing tools', { timeout: 30_000 }, () => {
  it('the pen draws a line to the pointer between clicks', () => {
    const { editor, viewport, click } = setup()
    editor.tool.setTool('pen')
    flushSync()
    click(100, 100)
    fireEvent.pointerMove(viewport, { pointerId: 1, clientX: 200, clientY: 150 })
    flushSync()
    const draft = viewport.querySelector('.path-draft path')!
    expect(draft.getAttribute('d')).toBe('M 0 0 C 0 0 100 50 100 50')
  })

  it('Ctrl+Z and Backspace remove the last pen point', () => {
    const { editor, viewport, key, click } = setup()
    editor.selection.select(['a'])
    editor.tool.setTool('pen')
    flushSync()
    click(100, 100)
    click(200, 100)
    click(200, 200)
    const anchors = () => viewport.querySelectorAll('.path-draft circle:not(.bezier-control)')
    expect(anchors()).toHaveLength(3)
    key({ key: 'z', ctrlKey: true })
    expect(anchors()).toHaveLength(2)
    key({ key: 'Backspace' })
    expect(anchors()).toHaveLength(1)
    // the document and the selection are untouched
    expect(editor.document.project.nodes.a).toBeDefined()
    expect(editor.document.canUndo()).toBe(false)
  })

  it('the active drawing tool shows its hint', () => {
    const { editor, view } = setup()
    expect(view.container.querySelector('.canvas-hints')).toBeNull()
    editor.tool.setTool('pen')
    flushSync()
    expect(view.container.querySelector('.canvas-hints')!.textContent).toContain('Enter')
    expect(view.container.querySelector('.canvas-hints')!.textContent).toContain('double-click')
  })
})
