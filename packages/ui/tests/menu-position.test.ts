// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { MENU_MARGIN, menuAt, placeMenu, placeSubmenu } from '../src/menu-position'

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
})
