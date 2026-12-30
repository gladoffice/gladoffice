// SPDX-License-Identifier: Apache-2.0
// Menus stay in the window (docs/spec/shell.md, Menus stay in the window): every right-click
// menu, its submenus and the menus opened by a long press or Shift+F10 are placed here. A menu
// opens at the pointer, flips left or up when there is no room, is clamped to the window (or
// the editor's area it is shown in) with an 8 px margin, and scrolls when that is shorter than
// the menu. A dropdown list (the shared MenuSelect) is placed below or above its trigger the
// same way.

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

/** The box of a dropdown's trigger, in viewport pixels. */
export interface MenuAnchor extends MenuTrigger {
  readonly bottom: number
}

/**
 * Where a dropdown list goes: below its trigger and aligned to its start edge; aligned to its
 * end edge, or shifted, when that runs past the window; above it when only that side has
 * room, else on the side with more room, with that room as its max height.
 */
export function placeDropdown(
  trigger: MenuAnchor,
  size: MenuSize,
  viewport: MenuViewport,
  options: { rtl?: boolean; margin?: number; gap?: number } = {},
): MenuPlacement {
  const margin = options.margin ?? MENU_MARGIN
  const gap = options.gap ?? 4
  const room = Math.max(0, viewport.width - 2 * margin)
  const w = Math.min(size.width, room)
  const fits = (x: number): boolean => x >= margin && x + w <= viewport.width - margin
  const start = options.rtl ? trigger.right - w : trigger.left
  const end = options.rtl ? trigger.left : trigger.right - w
  const x = fits(start) ? start : fits(end) ? end : start
  const below = Math.max(0, viewport.height - margin - trigger.bottom - gap)
  const above = Math.max(0, trigger.top - gap - margin)
  const down = size.height <= below || (size.height > above && below >= above)
  const maxHeight = down ? below : above
  const h = Math.min(size.height, maxHeight)
  return {
    left: Math.max(margin, Math.min(x, viewport.width - margin - w)),
    top: down ? trigger.bottom + gap : trigger.top - gap - h,
    maxWidth: room,
    maxHeight,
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

/**
 * The nearest ancestor that holds fixed boxes itself (`contain`, a transform, a filter…):
 * the box a menu is placed in, which may resize while the window does not (an editor pane).
 */
function holder(node: Element): Element | null {
  const set = (value: string | undefined) => !!value && value !== 'none' && value !== 'normal'
  // across a shadow root to its host (the AI settings panel)
  const up = (el: Element): Element | null =>
    el.parentElement ?? ((el.parentNode as ShadowRoot | null)?.host || null)
  for (let el = up(node); el; el = up(el)) {
    const style = getComputedStyle(el)
    if (
      set(style.transform) ||
      set(style.perspective) ||
      set(style.filter) ||
      /paint|layout|strict|content/.test(style.contain ?? '') ||
      /transform|perspective|filter/.test(style.willChange ?? '') ||
      set(style.containerType)
    )
      return el
  }
  return null
}

function fit(
  node: HTMLElement,
  place: Place,
  follow = false,
  anchor: Element | null = null,
): () => void {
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
    // measured at its full height, a scrolled list loses its place
    const { scrollTop } = node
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
    // a dropdown may have less room on the side it opens to
    style.maxHeight = limit(ownHeight, at.maxHeight)
    if (node.scrollTop !== scrollTop) node.scrollTop = scrollTop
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
  // a dropdown stays at its trigger when the page or a dialog scrolls; its own scrolling
  // moves no trigger
  const scrolled = (event: Event): void => {
    if (!node.contains(event.target as Node)) update()
  }
  if (follow) window.addEventListener('scroll', scrolled, { capture: true, passive: true })
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
  observer?.observe(node)
  // the pane the menu is placed in, and the row its trigger sits in, may resize while the
  // window does not, moving the trigger: their resizes re-place it (the DOM stays as it is)
  for (const box of [holder(node), anchor?.parentElement])
    if (box && box !== node) observer?.observe(box)
  return () => {
    live = false
    node.removeEventListener('focusin', focusin)
    node.removeEventListener('wheel', wheel)
    window.removeEventListener('resize', update)
    window.removeEventListener('scroll', scrolled, { capture: true })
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

/**
 * Keeps a dropdown list below (or above) its trigger element, at least as wide as the trigger
 * (or its own min width) and inside the window. Right to left follows the trigger's direction.
 * `clear`: what the list may not cover on its way down (a dialog's buttons).
 */
export function dropdownOf(
  trigger: Element | null | undefined,
  clear?: () => Element | null | undefined,
) {
  return (node: HTMLElement): (() => void) => {
    const own = getComputedStyle(node).minWidth
    // at least as wide as the trigger as it is now (it may widen with its pane), but never
    // wider than the window or the pane that holds the list (a fixed box's 100% is its
    // containing block: the window, or an editor's `contain: strict` pane)
    const least = (width: number): void => {
      const min = own.endsWith('px') ? `max(${own}, ${width}px)` : `${width}px`
      node.style.minWidth = `min(${min}, calc(100% - ${2 * MENU_MARGIN}px), calc(100vw - ${2 * MENU_MARGIN}px))`
    }
    least(trigger?.getBoundingClientRect().width ?? 0)
    const rtl = trigger ? getComputedStyle(trigger).direction === 'rtl' : false
    return fit(
      node,
      (size, viewport, origin) => {
        const box = trigger?.getBoundingClientRect() ?? { left: 0, right: 0, top: 0, bottom: 0 }
        least(box.right - box.left)
        const local = {
          left: box.left - origin.x,
          right: box.right - origin.x,
          top: box.top - origin.y,
          bottom: box.bottom - origin.y,
        }
        const end = (clear?.()?.getBoundingClientRect().top ?? Infinity) - origin.y + MENU_MARGIN
        const height = Math.min(viewport.height, end)
        return placeDropdown(local, size, { ...viewport, height }, { rtl })
      },
      true,
      trigger ?? null,
    )
  }
}
