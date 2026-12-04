// SPDX-License-Identifier: Apache-2.0
/**
 * Univer's menus stay in the window (docs/spec/shell.md, Menus stay in the window). Univer's
 * Popup clamps its context menu once, when it mounts, with a 2 px margin; the items arrive a
 * moment later, so a menu opened low in a narrow window grows past the bottom edge and is
 * never measured again. This watches Univer's popups and submenus and, when one crosses an
 * edge, moves it back with the CSS `translate` property (Univer writes only left and top), to
 * the 8 px margin the other menus keep. The panels already scroll (max height and
 * overflow-y in Univer's ContextMenuPanel).
 */
import { MENU_MARGIN } from '@gladoffice/ui/menu-position'

interface Box {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** How far a menu at `box` moves to lie inside `view` (0, 0 for one inside, or hidden). */
export function univerMenuShift(
  box: Box,
  view: { width: number; height: number },
): { x: number; y: number } {
  // Univer parks a hidden popup at -9999
  if (box.right < 0 || box.bottom < 0) return { x: 0, y: 0 }
  const axis = (start: number, end: number, size: number): number => {
    if (end > size - MENU_MARGIN) return Math.max(MENU_MARGIN - start, size - MENU_MARGIN - end)
    return start < MENU_MARGIN ? MENU_MARGIN - start : 0
  }
  return {
    x: axis(box.left, box.right, view.width),
    y: axis(box.top, box.bottom, view.height),
  }
}

const SELECTOR = 'section.univer-popup, [data-u-context-menu-submenu]'

export function installUniverMenuFit(root: HTMLElement = document.body): { dispose(): void } {
  const shifts = new WeakMap<HTMLElement, { x: number; y: number }>()
  const sizes = new ResizeObserver(() => schedule())
  const watched = new WeakSet<HTMLElement>()
  let frame = 0

  const fit = (menu: HTMLElement): void => {
    const now = shifts.get(menu) ?? { x: 0, y: 0 }
    // the popup's own box can be shorter than the panel inside it (overflow: visible)
    let box = menu.getBoundingClientRect()
    for (let child = menu.firstElementChild; child; child = child.firstElementChild) {
      const inner = child.getBoundingClientRect()
      box = new DOMRect(
        Math.min(box.left, inner.left),
        Math.min(box.top, inner.top),
        Math.max(box.right, inner.right) - Math.min(box.left, inner.left),
        Math.max(box.bottom, inner.bottom) - Math.min(box.top, inner.top),
      )
    }
    // no layout (its tab behind another, display none): nothing to fit. Moving it there made
    // the next look find it moved and move it back, every frame (shell.md, Background tabs rest)
    if (!box.width && !box.height) return
    // where Univer put it, before our shift
    const base = {
      left: box.left - now.x,
      top: box.top - now.y,
      right: box.right - now.x,
      bottom: box.bottom - now.y,
    }
    const next = univerMenuShift(base, { width: window.innerWidth, height: window.innerHeight })
    if (next.x === now.x && next.y === now.y) return
    shifts.set(menu, next)
    menu.style.translate = next.x || next.y ? `${next.x}px ${next.y}px` : ''
  }

  const check = (): void => {
    frame = 0
    for (const menu of root.querySelectorAll<HTMLElement>(SELECTOR)) {
      if (!watched.has(menu)) {
        watched.add(menu)
        sizes.observe(menu)
      }
      fit(menu)
    }
  }
  function schedule(): void {
    if (!frame) frame = requestAnimationFrame(check)
  }

  const mutations = new MutationObserver(schedule)
  mutations.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['style'],
  })
  window.addEventListener('resize', schedule)
  // the popup's opening transition scales it: measure again once it ends
  root.addEventListener('transitionend', schedule, true)
  root.addEventListener('animationend', schedule, true)
  return {
    dispose() {
      mutations.disconnect()
      sizes.disconnect()
      window.removeEventListener('resize', schedule)
      root.removeEventListener('transitionend', schedule, true)
      root.removeEventListener('animationend', schedule, true)
      if (frame) cancelAnimationFrame(frame)
      frame = 0
    },
  }
}
