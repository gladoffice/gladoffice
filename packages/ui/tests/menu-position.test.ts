// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest'
import {
  MENU_MARGIN,
  dropdownOf,
  menuAt,
  placeDropdown,
  placeMenu,
  placeSubmenu,
} from '../src/menu-position'

const view = { width: 1280, height: 420 }
const menu = { width: 220, height: 300 }

describe('Menus stay in the window', () => {
  it('menu opens at the pointer when there is room', () => {
    expect(placeMenu({ x: 100, y: 50 }, menu, view)).toMatchObject({ left: 100, top: 50 })
  })

  it('menu flips left and up near the bottom-right corner', () => {
    const at = placeMenu({ x: 1270, y: 410 }, menu, view)
    expect(at).toMatchObject({ left: 1270 - 220, top: 410 - 300 })
  })

  it('menu clamps to the window when neither side has room', () => {
    // 300 px tall at y = 200 in a 420 px window: neither below (500) nor above (-100) fits
    const at = placeMenu({ x: 10, y: 200 }, menu, view)
    expect(at.top).toBe(view.height - MENU_MARGIN - menu.height)
    expect(at.top).toBeGreaterThanOrEqual(MENU_MARGIN)
  })

  it('menu taller than the window gets the window less both margins as max height', () => {
    const at = placeMenu({ x: 600, y: 400 }, { width: 220, height: 900 }, view)
    expect(at.maxHeight).toBe(view.height - 2 * MENU_MARGIN)
    expect(at.top).toBe(MENU_MARGIN)
  })

  it('menu wider than a narrow window keeps the margin', () => {
    const at = placeMenu(
      { x: 300, y: 10 },
      { width: 400, height: 100 },
      { width: 320, height: 600 },
    )
    expect(at.left).toBe(MENU_MARGIN)
    expect(at.maxWidth).toBe(320 - 2 * MENU_MARGIN)
  })

  it('right-to-left menu opens to the left of the pointer', () => {
    expect(placeMenu({ x: 600, y: 50 }, menu, view, { rtl: true }).left).toBe(600 - 220)
    // and to the right when the left has no room
    expect(placeMenu({ x: 100, y: 50 }, menu, view, { rtl: true }).left).toBe(100)
  })

  it('submenu opens beside its trigger and flips to the other side', () => {
    const size = { width: 200, height: 160 }
    const near = { left: 100, right: 320, top: 40 }
    expect(placeSubmenu(near, size, view)).toMatchObject({ left: 316, top: 40 })
    const far = { left: 1000, right: 1220, top: 40 }
    expect(placeSubmenu(far, size, view).left).toBe(1000 - 200 + 4)
  })

  it('submenu is pushed up and clamped at the bottom of the window', () => {
    const at = placeSubmenu({ left: 100, right: 320, top: 380 }, { width: 200, height: 160 }, view)
    expect(at.top).toBe(view.height - MENU_MARGIN - 160)
    const tall = placeSubmenu(
      { left: 100, right: 320, top: 380 },
      { width: 200, height: 900 },
      view,
    )
    expect(tall.top).toBe(MENU_MARGIN)
    expect(tall.maxHeight).toBe(view.height - 2 * MENU_MARGIN)
  })

  it('submenu with no room on either side stays inside the window', () => {
    const at = placeSubmenu(
      { left: 20, right: 300, top: 0 },
      { width: 290, height: 100 },
      { width: 320, height: 600 },
    )
    expect(at.left).toBeGreaterThanOrEqual(MENU_MARGIN)
    expect(at.left + 290).toBeLessThanOrEqual(320 - MENU_MARGIN + 0.001)
  })

  it('menuAt scrolls a tall menu and places it', () => {
    const node = document.createElement('div')
    document.body.append(node)
    const undo = menuAt({ x: 5, y: 5 })(node)
    expect(node.style.position).toBe('fixed')
    expect(node.style.overflowY).toBe('auto')
    expect(node.style.overscrollBehavior).toBe('contain')
    expect(node.style.maxHeight).toBe(`${window.innerHeight - 2 * MENU_MARGIN}px`)
    expect(node.style.left).toBe(`${MENU_MARGIN}px`)
    undo()
    node.remove()
  })

  it('dropdown opens below its trigger when there is room', () => {
    const trigger = { left: 100, right: 260, top: 40, bottom: 70 }
    expect(placeDropdown(trigger, menu, view)).toMatchObject({ left: 100, top: 74 })
    // right to left: aligned to the trigger's right edge
    expect(placeDropdown(trigger, { width: 120, height: 100 }, view, { rtl: true }).left).toBe(
      260 - 120,
    )
  })

  it('dropdown flips above its trigger when only that side has room', () => {
    const trigger = { left: 100, right: 260, top: 380, bottom: 410 }
    const at = placeDropdown(trigger, menu, view)
    expect(at.top).toBe(380 - 4 - 300)
    expect(at.maxHeight).toBe(380 - 4 - MENU_MARGIN)
  })

  it('dropdown on neither side gets the larger room as max height', () => {
    // a 390 x 844 phone, the trigger at 489..519: 317 px below, 477 above
    const phone = { width: 390, height: 844 }
    const trigger = { left: 120, right: 292, top: 489, bottom: 519 }
    const tall = placeDropdown(trigger, { width: 250, height: 600 }, phone)
    expect(tall.maxHeight).toBe(489 - 4 - MENU_MARGIN)
    expect(tall.top).toBe(MENU_MARGIN)
    // a short list near the bottom still opens below when it fits
    const below = placeDropdown(trigger, { width: 250, height: 300 }, phone)
    expect(below.top).toBe(523)
    expect(below.top + 300).toBeLessThanOrEqual(phone.height - MENU_MARGIN)
  })

  it('dropdown wider than a phone shifts inside the window', () => {
    const phone = { width: 390, height: 844 }
    const trigger = { left: 150, right: 292, top: 100, bottom: 130 }
    // right-aligned to the trigger when that fits
    expect(placeDropdown(trigger, { width: 260, height: 200 }, phone).left).toBe(292 - 260)
    // shifted, and capped at the window less both margins, when neither edge fits
    const wide = placeDropdown(trigger, { width: 330, height: 200 }, phone)
    expect(wide.left).toBe(390 - MENU_MARGIN - 330)
    expect(wide.maxWidth).toBe(390 - 2 * MENU_MARGIN)
    const wider = placeDropdown(trigger, { width: 500, height: 200 }, phone)
    expect(wider.left).toBe(MENU_MARGIN)
  })

  it('dropdownOf fixes the list to its trigger, at least as wide as the trigger', () => {
    const trigger = document.createElement('button')
    const node = document.createElement('div')
    document.body.append(trigger, node)
    trigger.getBoundingClientRect = () => new DOMRect(20, 30, 150, 28)
    const undo = dropdownOf(trigger)(node)
    expect(node.style.position).toBe('fixed')
    expect(node.style.overflowY).toBe('auto')
    expect(node.style.top).toBe(`${30 + 28 + 4}px`)
    expect(node.style.left).toBe('20px')
    expect(node.style.minWidth).toContain('150px')
    undo()
    node.remove()
    trigger.remove()
  })

  it('a dropdown keeps its place while it scrolls and while the page or window moves it', () => {
    const trigger = document.createElement('button')
    const node = document.createElement('div')
    const row = node.appendChild(document.createElement('div'))
    document.body.append(trigger, node)
    let y = 30
    trigger.getBoundingClientRect = () => new DOMRect(20, y, 150, 28)
    // as a browser does: a box as tall as its content has nothing to scroll
    let at = 0
    Object.defineProperty(node, 'scrollTop', {
      get: () => {
        if (parseFloat(node.style.maxHeight) >= window.innerHeight - 2 * MENU_MARGIN) at = 0
        return at
      },
      set: (value: number) => (at = value),
    })
    Object.defineProperty(node, 'offsetHeight', {
      // reading the layout clamps the scroll
      get: () => (void node.scrollTop, 2000),
    })
    const undo = dropdownOf(trigger)(node)
    node.scrollTop = 120
    for (const target of [node, row]) {
      target.dispatchEvent(new Event('scroll'))
      expect(node.scrollTop).toBe(120)
    }
    y = 60
    document.dispatchEvent(new Event('scroll'))
    expect(node.style.top).toBe(`${60 + 28 + 4}px`)
    expect(node.scrollTop).toBe(120)
    y = 40
    window.dispatchEvent(new Event('resize'))
    expect(node.style.top).toBe(`${40 + 28 + 4}px`)
    expect(node.scrollTop).toBe(120)
    undo()
    node.remove()
    trigger.remove()
  })

  it('dropdownOf follows its trigger when only the pane it opens in resizes', () => {
    // a pane resize moves a right-aligned trigger without resizing the list or the window
    const watched: { target: Element; fire: () => void }[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(target: Element) {
          watched.push({ target, fire: this.callback })
        }
        disconnect() {}
      },
    )
    // an editor pane holds fixed boxes itself (`contain: strict` in the app; a transform here)
    const pane = document.body.appendChild(document.createElement('div'))
    pane.style.transform = 'translateX(0)'
    const row = pane.appendChild(document.createElement('div'))
    const trigger = row.appendChild(document.createElement('button'))
    const node = row.appendChild(document.createElement('div'))
    let x = 500
    let width = 140
    trigger.getBoundingClientRect = () => new DOMRect(x, 30, width, 28)
    const undo = dropdownOf(trigger)(node)
    expect(node.style.left).toBe('500px')
    // the DOM stays as it is: no box is added beside the list
    expect(row.children.length).toBe(2)
    expect(watched.map((w) => w.target)).toContain(pane)
    x = 200
    width = 300
    for (const { target, fire } of watched) if (target === pane) fire()
    expect(node.style.left).toBe('200px')
    // and stays at least as wide as the trigger, which widened with the pane
    expect(node.style.minWidth).toContain('300px')
    undo()
    pane.remove()
    vi.unstubAllGlobals()
  })

  it('dropdownOf finds its pane across a shadow root (the AI settings)', () => {
    const watched: Element[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(target: Element) {
          watched.push(target)
        }
        disconnect() {}
      },
    )
    const pane = document.body.appendChild(document.createElement('div'))
    pane.style.transform = 'translateX(0)'
    const host = pane.appendChild(document.createElement('div'))
    const root = host.attachShadow({ mode: 'open' })
    const row = root.appendChild(document.createElement('div'))
    const trigger = row.appendChild(document.createElement('button'))
    const node = row.appendChild(document.createElement('div'))
    const undo = dropdownOf(trigger)(node)
    expect(watched).toContain(pane)
    undo()
    pane.remove()
    vi.unstubAllGlobals()
  })
})
