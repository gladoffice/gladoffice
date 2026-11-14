// SPDX-License-Identifier: Apache-2.0
// Menus stay in the window (docs/spec/shell.md, Menus stay in the window): every right-click
// menu, its submenus and the menus opened by a long press or Shift+F10 are placed here. A menu
// opens at the pointer, flips left or up when there is no room, is clamped to the window (or
// the editor's area it is shown in) with an 8 px margin, and scrolls when that is shorter than
// the menu.

/** The gap kept between a menu and the window's edges. */
export const MENU_MARGIN = 8

export interface MenuPoint {
  readonly x: number
  readonly y: number
}
export interface MenuSize {
  readonly width: number
  readonly height: number
}
export interface MenuViewport {
  readonly width: number
  readonly height: number
}
export interface MenuPlacement {
  readonly left: number
  readonly top: number
  /** the most the menu may grow to: the window less both margins */
  readonly maxWidth: number
  readonly maxHeight: number
}
/** The box of a submenu's trigger, in viewport pixels. */
export interface MenuTrigger {
  readonly left: number
  readonly right: number
  readonly top: number
}

/**
 * One axis: open after `at` (to the right, downwards) when it fits, else before it (flipped),
 * else clamped against the far edge. `before` prefers the flipped side (a right-to-left menu).
 */
function axis(at: number, size: number, view: number, margin: number, before = false): number {
  const room = Math.max(0, view - 2 * margin)
  const s = Math.min(size, room)
  const after = at + s <= view - margin
  const flipped = at - s >= margin
  const [first, second] = before ? [flipped, after] : [after, flipped]
  const start = first ? (before ? at - s : at) : second ? (before ? at : at - s) : view - margin - s
  return Math.max(margin, Math.min(start, view - margin - s))
}

/** Where a menu of `size` opened at `at` goes. */
export function placeMenu(
  at: MenuPoint,
  size: MenuSize,
  viewport: MenuViewport,
  options: { rtl?: boolean; margin?: number } = {},
): MenuPlacement {
  const margin = options.margin ?? MENU_MARGIN
  return {
    left: axis(at.x, size.width, viewport.width, margin, options.rtl),
    top: axis(at.y, size.height, viewport.height, margin),
    maxWidth: Math.max(0, viewport.width - 2 * margin),
    maxHeight: Math.max(0, viewport.height - 2 * margin),
  }
}

/**
 * Where a submenu goes: beside its trigger on the reading side, on the other side when there
 * is no room, level with the trigger and pushed up as far as the window needs.
 */
export function placeSubmenu(
  trigger: MenuTrigger,
  size: MenuSize,
  viewport: MenuViewport,
  options: { rtl?: boolean; margin?: number; overlap?: number } = {},
): MenuPlacement {
  const margin = options.margin ?? MENU_MARGIN
  const overlap = options.overlap ?? 4
  const room = Math.max(0, viewport.width - 2 * margin)
  const w = Math.min(size.width, room)
  const right = trigger.right - overlap
  const left = trigger.left - w + overlap
  const fits = (x: number): boolean => x >= margin && x + w <= viewport.width - margin
  const [first, second] = options.rtl ? [left, right] : [right, left]
  // neither side fits: the side with more room, clamped below
  const x = fits(first)
    ? first
    : fits(second)
      ? second
      : viewport.width - margin - right >= trigger.left + overlap - margin
        ? right
        : left
  const h = Math.min(size.height, Math.max(0, viewport.height - 2 * margin))
  return {
    left: Math.max(margin, Math.min(x, viewport.width - margin - w)),
    top: Math.max(margin, Math.min(trigger.top, viewport.height - margin - h)),
    maxWidth: room,
    maxHeight: Math.max(0, viewport.height - 2 * margin),
  }
}

type Place = (size: MenuSize, viewport: MenuViewport, origin: MenuPoint) => MenuPlacement

/**
 * The box a fixed menu is placed in and clipped to, in viewport pixels: the window, or the
 * part of it an ancestor shows when it holds fixed boxes itself (the shell's editor page has
 * `contain: strict`, so a menu inside an editor stays inside the editor's area). A menu in the
 * top layer (a popover) always has the window. A fixed probe beside the menu, `inset: 0`,
 * covers exactly that containing block.
 */
function frame(node: HTMLElement): { left: number; top: number; area: DOMRectReadOnly } {
  const view = new DOMRect(0, 0, window.innerWidth, window.innerHeight)
  let topLayer = false
  try {
    topLayer = node.matches(':popover-open, :modal')
  } catch {
    // a browser without popovers
  }
  if (topLayer || !node.parentNode) return { left: 0, top: 0, area: view }
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none'
  node.parentNode.insertBefore(probe, node)
  const box = probe.getBoundingClientRect()
  probe.remove()
  const left = Math.max(0, box.left)
  const top = Math.max(0, box.top)
  const right = Math.min(view.width, box.width ? box.left + box.width : view.width)
  const bottom = Math.min(view.height, box.height ? box.top + box.height : view.height)
  return {
    left: box.left,
    top: box.top,
    area: new DOMRect(left, top, Math.max(0, right - left), Math.max(0, bottom - top)),
  }
}

function fit(node: HTMLElement, place: Place): () => void {
  const style = node.style
  // a menu's own, smaller limits stay (a 260 px wide menu, a 320 px high submenu)
  const own = getComputedStyle(node)
  const limit = (value: string, px: number): string =>
    value && value !== 'none' ? `min(${value}, ${px}px)` : `${px}px`
  const ownWidth = own.maxWidth
  const ownHeight = own.maxHeight
  style.position = 'fixed'
  style.right = 'auto'
  style.bottom = 'auto'
  style.overflowY = 'auto'
  style.overscrollBehavior = 'contain'
  let live = true
  const update = (): void => {
    if (!live) return
    const { left, top, area } = frame(node)
    style.maxWidth = limit(ownWidth, Math.max(0, area.width - 2 * MENU_MARGIN))
    style.maxHeight = limit(ownHeight, Math.max(0, area.height - 2 * MENU_MARGIN))
    // offset sizes ignore an opening animation's transform
    const at = place(
      {
        width: node.offsetWidth || node.getBoundingClientRect().width,
        height: node.offsetHeight || node.getBoundingClientRect().height,
      },
      { width: area.width, height: area.height },
      { x: area.left, y: area.top },
    )
    style.left = `${at.left + area.left - left}px`
    style.top = `${at.top + area.top - top}px`
  }
  update()
  // arrow keys move the focus: keep the focused item in sight in a scrolling menu
  const focusin = (event: FocusEvent): void => {
    if (
      event.target instanceof Element &&
      event.target !== node &&
      node.scrollHeight > node.clientHeight
    )
      event.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
  // a wheel over the menu scrolls it; it must not reach the editor (or close the menu)
  const wheel = (event: WheelEvent): void => event.stopPropagation()
  node.addEventListener('focusin', focusin)
  node.addEventListener('wheel', wheel, { passive: true })
  window.addEventListener('resize', update)
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
  observer?.observe(node)
  return () => {
    live = false
    node.removeEventListener('focusin', focusin)
    node.removeEventListener('wheel', wheel)
    window.removeEventListener('resize', update)
    observer?.disconnect()
  }
}

/**
 * Keeps a menu opened at `at` (viewport pixels) inside the window: a Svelte attachment
 * (`{@attach menuAt(point)}`), or call it with the node from a React layout effect. The
 * returned function undoes the listeners.
 */
export function menuAt(at: MenuPoint, options: { rtl?: boolean } = {}) {
  return (node: HTMLElement): (() => void) =>
    fit(node, (size, viewport, origin) =>
      placeMenu({ x: at.x - origin.x, y: at.y - origin.y }, size, viewport, options),
    )
}

/** Keeps a submenu beside its trigger element and inside the window. */
export function submenuOf(trigger: Element | null | undefined, options: { rtl?: boolean } = {}) {
  return (node: HTMLElement): (() => void) =>
    fit(node, (size, viewport, origin) => {
      const box = trigger?.getBoundingClientRect() ?? { left: 0, right: 0, top: 0 }
      const local = {
        left: box.left - origin.x,
        right: box.right - origin.x,
        top: box.top - origin.y,
      }
      return placeSubmenu(local, size, viewport, options)
    })
}
