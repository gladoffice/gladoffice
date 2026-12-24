// SPDX-License-Identifier: Apache-2.0
// The CAD view (docs/spec/viewers.md, CAD drawing › View).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CadActions from '../src/CadActions.svelte'
import CadView from '../src/CadView.svelte'
import { CadController, ZOOM_STEP } from '../src/controller.svelte'
import { en } from '../src/locales/en'
import { parseDxf } from '../src/parse'
import { paddedExtent } from '../src/svg'
import { ascii, dxfGroups, line } from './fixtures'

/** a control by its data-command (docs/testing/coverage.md) */
const control = (root: ParentNode, command: string) =>
  root.querySelector<HTMLButtonElement>(`[data-command="${command}"]`)!
/** the name a button carries, in its label or its text */
const nameOf = (button: HTMLElement) => button.getAttribute('aria-label') ?? button.textContent!

const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((cleanup) => cleanup()))

async function setup() {
  const drawing = await parseDxf(
    ascii(
      dxfGroups({
        layers: [
          [
            [2, 'Walls'],
            [62, 1],
            [70, 0],
          ],
          [
            [2, 'Notes'],
            [62, 2],
            [70, 0],
          ],
        ],
        entities: [line(0, 0, 100, 50, [[8, 'Walls']]), line(0, 0, 10, 10, [[8, 'Notes']])],
      }),
    ),
  )
  const view = new CadController(drawing)
  const ui = { strings: en, lang: 'en' as const }
  const target = document.body.appendChild(document.createElement('div'))
  const actions = document.body.appendChild(document.createElement('div'))
  const apps = [
    mount(CadView, { target, props: { ui, view } }),
    mount(CadActions, { target: actions, props: { ui, view } }),
  ]
  cleanups.push(() => {
    apps.forEach((app) => void unmount(app))
    target.remove()
    actions.remove()
  })
  view.resize(400, 300)
  flushSync()
  return { drawing, view, target, actions }
}

describe('view', () => {
  it('the wheel zooms about the pointer', async () => {
    const { view, target } = await setup()
    const before = view.toDrawing(120, 80)
    const scale = view.scale
    const host = target.querySelector<HTMLElement>('[data-cad-view]')!
    const wheel = new WheelEvent('wheel', {
      deltaY: -200,
      clientX: 120,
      clientY: 80,
      cancelable: true,
    })
    host.dispatchEvent(wheel)
    flushSync()
    expect(wheel.defaultPrevented).toBe(true)
    expect(view.scale).toBeGreaterThan(scale)
    const after = view.toDrawing(120, 80)
    expect(after[0]).toBeCloseTo(before[0], 9)
    expect(after[1]).toBeCloseTo(before[1], 9)
    expect(target.querySelector('[data-cad-transform]')!.getAttribute('transform')).toBe(
      `matrix(${view.scale} 0 0 ${view.scale} ${view.x} ${view.y})`,
    )
  })

  it('Fit shows the whole extent', async () => {
    const { drawing, view, actions } = await setup()
    view.zoomBy(6, 30, 30)
    view.panBy(500, -200)
    control(actions, 'cad.toolbar.fit').click()
    flushSync()
    const [x, y, w, h] = paddedExtent(drawing)
    const screen = (px: number, py: number) => [px * view.scale + view.x, -py * view.scale + view.y]
    const [left, top] = screen(x, y + h)
    const [right, bottom] = screen(x + w, y)
    for (const n of [left, right]) expect(n).toBeGreaterThanOrEqual(-1e-9)
    for (const n of [left, right]) expect(n).toBeLessThanOrEqual(400 + 1e-9)
    for (const n of [top, bottom]) expect(n).toBeGreaterThanOrEqual(-1e-9)
    for (const n of [top, bottom]) expect(n).toBeLessThanOrEqual(300 + 1e-9)
    // the wider side fills the view
    expect(right! - left!).toBeCloseTo(400, 6)
    // and `0` fits too
    view.zoomBy(3)
    const host = document.querySelector<HTMLElement>('[data-cad-view]')!
    host.dispatchEvent(new KeyboardEvent('keydown', { key: '0', bubbles: true }))
    expect(view.scale).toBeCloseTo(400 / w, 9)
  })

  it('unticking a layer hides its entities', async () => {
    const { target, actions } = await setup()
    const group = (index: number) => target.querySelector(`g[data-layer="${index}"]`)!
    expect(group(1).getAttribute('display')).toBeNull()
    control(actions, 'cad.toolbar.layers').click()
    flushSync()
    // the Layers list is a shared menu of checkbox rows (shell.md, Editor families)
    const menu = actions.querySelector('.gladoffice-menu[data-cad-layer-list]')!
    expect(menu).not.toBeNull()
    const rows = actions.querySelectorAll<HTMLButtonElement>('[data-cad-layer]')
    expect([...rows].map((row) => row.textContent!.trim())).toEqual(['✓Walls', '✓Notes'])
    expect([...rows].map((row) => row.getAttribute('role'))).toEqual([
      'menuitemcheckbox',
      'menuitemcheckbox',
    ])
    expect([...rows].map((row) => row.getAttribute('aria-checked'))).toEqual(['true', 'true'])
    rows[1]!.click()
    flushSync()
    expect(group(1).getAttribute('display')).toBe('none')
    expect(group(0).getAttribute('display')).toBeNull()
    // the menu took the focus on its first row, and the arrow keys move through it
    const down = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    expect(document.activeElement).toBe(rows[0])
    rows[0]!.dispatchEvent(down)
    expect(document.activeElement).toBe(rows[1])
    // the menu stays open for the next layer
    expect(actions.querySelector('[data-cad-layer="1"]')!.getAttribute('aria-checked')).toBe(
      'false',
    )
    // the ground button draws again; the layer stays hidden
    const ground = actions.querySelector<HTMLButtonElement>('[data-cad-ground]')!
    ground.click()
    flushSync()
    expect(ground.getAttribute('aria-label')).toBe('Dark background')
    expect(group(1).getAttribute('display')).toBe('none')
  })

  it('Escape on the Layers button or in its menu closes the menu and focuses the button', async () => {
    const { actions } = await setup()
    const button = control(actions, 'cad.toolbar.layers')
    const menu = () => actions.querySelector('[data-cad-layer-list]')
    const escape = (on: Element) =>
      on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    // a click focuses the button and leaves the focus there (Chromium): Escape still closes
    button.click()
    button.focus()
    flushSync()
    expect(menu()).not.toBeNull()
    escape(button)
    flushSync()
    expect(menu()).toBeNull()
    expect(button.getAttribute('aria-expanded')).toBe('false')
    button.click()
    flushSync()
    escape(actions.querySelector('[data-cad-layer="0"]')!)
    flushSync()
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(button)
  })

  it('the Layers menu stays in the window on a phone', async () => {
    const { actions } = await setup()
    const button = control(actions, 'cad.toolbar.layers')
    const [width, height] = [window.innerWidth, window.innerHeight]
    Object.assign(window, { innerWidth: 390, innerHeight: 844 })
    const box = (x: number, y: number, w: number, h: number) => new DOMRect(x, y, w, h)
    // the button near the right edge, the menu 214 px wide (the sweep's 390 px phone)
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this === button) return box(185, 64, 28, 28)
        if (this.matches('[data-cad-layer-list]')) return box(0, 0, 214, 96)
        return box(0, 0, 390, 844)
      })
    try {
      button.click()
      flushSync()
      const menu = actions.querySelector<HTMLElement>('[data-cad-layer-list]')!
      expect(menu.style.position).toBe('fixed')
      const left = parseFloat(menu.style.left)
      expect(left).toBeGreaterThanOrEqual(8)
      expect(left + 214).toBeLessThanOrEqual(390 - 8)
      expect(parseFloat(menu.style.top)).toBe(64 + 28 + 2)
    } finally {
      rect.mockRestore()
      Object.assign(window, { innerWidth: width, innerHeight: height })
    }
  })

  it('the CAD buttons are named toolbar buttons', async () => {
    const { actions } = await setup()
    const buttons = [...actions.querySelectorAll<HTMLButtonElement>('button')]
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      'Fit',
      'Zoom out',
      'Zoom in',
      'Layers',
      'Light background',
    ])
    for (const button of buttons) {
      expect(button.classList.contains('gladoffice-tool-button')).toBe(true)
      expect(button.title).toBe(button.getAttribute('aria-label'))
      expect(button.textContent!.trim()).toBe('')
    }
  })

  it('Zoom out shrinks the drawing about the centre, Zoom in grows it back', async () => {
    const { view, actions, target } = await setup()
    const scale = view.scale
    const centre = view.toDrawing(200, 150)
    control(actions, 'cad.toolbar.zoom-out').click()
    flushSync()
    expect(view.scale).toBeCloseTo(scale / ZOOM_STEP, 9)
    const after = view.toDrawing(200, 150)
    expect(after[0]).toBeCloseTo(centre[0], 9)
    expect(after[1]).toBeCloseTo(centre[1], 9)
    expect(target.querySelector('[data-cad-transform]')!.getAttribute('transform')).toBe(
      `matrix(${view.scale} 0 0 ${view.scale} ${view.x} ${view.y})`,
    )
    control(actions, 'cad.toolbar.zoom-in').click()
    flushSync()
    expect(view.scale).toBeCloseTo(scale, 9)
  })

  it("the ground button switches the drawing's ground between dark and light", async () => {
    const { target, actions } = await setup()
    const host = target.querySelector<HTMLElement>('[data-cad-view]')!
    // the paint on each ground is render.test's (colour 7 contrasts with the ground)
    expect(host.style.background).toBe('rgb(33, 40, 48)')
    control(actions, 'cad.toolbar.ground').click()
    flushSync()
    expect(host.style.background).toBe('rgb(255, 255, 255)')
    expect(nameOf(control(actions, 'cad.toolbar.ground'))).toContain('Dark background')
    control(actions, 'cad.toolbar.ground').click()
    flushSync()
    expect(host.style.background).toBe('rgb(33, 40, 48)')
    expect(nameOf(control(actions, 'cad.toolbar.ground'))).toContain('Light background')
  })

  it('a drag pans the drawing and a pinch zooms it', async () => {
    const { view, target } = await setup()
    const host = target.querySelector<HTMLElement>('[data-cad-view]')!
    const pointer = (type: string, id: number, x: number, y: number) =>
      host.dispatchEvent(
        new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, button: 0, bubbles: true }),
      )
    const [x, y] = [view.x, view.y]
    pointer('pointerdown', 1, 100, 100)
    pointer('pointermove', 1, 130, 80)
    pointer('pointerup', 1, 130, 80)
    flushSync()
    expect(view.x).toBeCloseTo(x + 30, 9)
    expect(view.y).toBeCloseTo(y - 20, 9)
    // moving without a button down does nothing
    pointer('pointermove', 1, 300, 300)
    expect(view.x).toBeCloseTo(x + 30, 9)
    // two pointers moving apart zoom in by their spread
    const scale = view.scale
    pointer('pointerdown', 2, 100, 100)
    pointer('pointerdown', 3, 200, 100)
    pointer('pointermove', 3, 300, 100)
    flushSync()
    expect(view.scale).toBeCloseTo(scale * 2, 9)
    expect(target.querySelector('[data-cad-transform]')!.getAttribute('transform')).toBe(
      `matrix(${view.scale} 0 0 ${view.scale} ${view.x} ${view.y})`,
    )
  })
})
