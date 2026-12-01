// SPDX-License-Identifier: Apache-2.0
/**
 * The narrow top bar's Menu (docs/spec/shell.md, Header › Narrow bar): one menu button that
 * holds every icon of the bar. Its rows act directly, or open a submenu (Information,
 * Language) on hover, tap or keyboard. It wires the markup TopBar.svelte renders, in the app
 * and, through the static pages' script, on the static pages, the style site and the
 * Help site and the developer docs; framework-free for that reason.
 */
import { HoverMenu } from './hover-menu'

/** the toggled state of a menu's button and list */
function reflect(button: Element, list: HTMLElement, open: boolean): void {
  button.setAttribute('aria-expanded', String(open))
  list.hidden = !open
  list.inert = !open
}

/** the room a submenu keeps from the window's edges, in px */
const EDGE = 8

/**
 * A submenu opens beside its row towards the middle of the window (CSS); where that side has
 * too little room (a phone, a long language name) it overlaps the Menu instead, its outer
 * edge kept inside the window.
 */
function place(wrapper: HTMLElement, panel: HTMLElement): void {
  panel.style.left = panel.style.right = panel.style.top = panel.style.maxHeight = ''
  const row = wrapper.getBoundingClientRect()
  const box = panel.getBoundingClientRect()
  if (box.left < EDGE || box.right > innerWidth - EDGE) {
    // below its row, so the row stays readable, and inside the window
    panel.style.top = `${row.height}px`
    if (box.left < EDGE) {
      panel.style.right = 'auto'
      panel.style.left = `${EDGE - row.left}px`
    } else {
      panel.style.left = 'auto'
      panel.style.right = `${row.right - (innerWidth - EDGE)}px`
    }
  }
  // a long submenu scrolls inside the window, whatever row it hangs from (its height
  // untransformed: it opens scaled down, growing from its top)
  const room = innerHeight - EDGE - panel.getBoundingClientRect().top
  if (panel.offsetHeight > room) panel.style.maxHeight = `${Math.max(room, 0)}px`
}

/** Wires `root` (the `.bar-menu` disclosure); returns what undoes it. */
export function wireBarMenu(root: HTMLDetailsElement): () => void {
  const button = root.querySelector<HTMLElement>('.bar-menu-button')!
  const list = root.querySelector<HTMLElement>('.bar-menu-list')!
  const subs: HoverMenu[] = []
  const top = new HoverMenu('[data-bar-item]', '.bar-menu-button', ['[data-bar-item]'], (open) => {
    root.open = open
    reflect(button, list, open)
    if (!open) for (const sub of subs) sub.hide()
  })
  top.root = root
  top.list = list
  // the markup leaves the list open to the native disclosure, for a page without a script
  reflect(button, list, false)
  // every listener goes with one abort
  const wiring = new AbortController()
  const on = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement | Window,
    type: K,
    listener: (event: HTMLElementEventMap[K]) => void,
    capture = false,
  ) => target.addEventListener(type, listener as EventListener, { capture, signal: wiring.signal })

  on(root, 'pointerenter', top.enter)
  on(root, 'pointerleave', top.leave)
  on(root, 'keydown', top.keydown)
  on(root, 'focusout', top.focusout)
  on(button, 'focus', top.focused)
  on(button, 'click', (event) => {
    event.preventDefault()
    top.press(event)
  })
  // a row that acts closes the menu; a submenu's own row only opens its submenu. It closes
  // once the click is handled: the row's own handler, delegated to the document, still finds
  // it in place (the theme reveal starts from its centre)
  on(list, 'click', (event) => {
    const item = (event.target as Element).closest('a, button')
    if (item && !item.hasAttribute('aria-haspopup')) setTimeout(top.hide)
  })

  for (const wrapper of root.querySelectorAll<HTMLElement>('[data-bar-sub]')) {
    const trigger = wrapper.querySelector<HTMLElement>('[data-bar-item]')!
    const panel = wrapper.querySelector<HTMLElement>('.bar-submenu')!
    const sub: HoverMenu = new HoverMenu(
      '[data-sub-item]',
      '[data-bar-item]',
      ['[aria-checked="true"]', '[data-sub-item]'],
      (open) => {
        reflect(trigger, panel, open)
        if (!open) return
        place(wrapper, panel)
        // one submenu at a time
        for (const other of subs) if (other !== sub) other.hide()
      },
    )
    sub.root = wrapper
    sub.list = panel
    reflect(trigger, panel, false)
    subs.push(sub)
    const rtl = () => getComputedStyle(wrapper).direction === 'rtl'
    // the arrow that points into the submenu, and the one that points back
    const inward = () => (rtl() ? 'ArrowLeft' : 'ArrowRight')
    const outward = () => (rtl() ? 'ArrowRight' : 'ArrowLeft')
    on(wrapper, 'pointerenter', sub.enter)
    on(wrapper, 'pointerleave', sub.leave)
    on(wrapper, 'focusout', sub.focusout)
    on(trigger, 'focus', sub.focused)
    on(trigger, 'click', (event) => {
      event.preventDefault()
      sub.press(event)
    })
    on(trigger, 'keydown', (event) => {
      // Escape on an open submenu's row closes that submenu, not the menu
      if (event.key === 'Escape' && sub.open) sub.hide()
      else if (event.key === inward()) sub.show(true)
      else return
      event.preventDefault()
      event.stopPropagation()
    })
    on(panel, 'keydown', (event) => {
      if (event.key === outward()) {
        event.preventDefault()
        sub.hide()
        sub.returnFocus()
      } else if (['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        // Escape closes this level only
        sub.keydown(event)
      } else return
      event.stopPropagation()
    })
  }

  on(window, 'pointerdown', (event) => {
    top.outside(event)
    for (const sub of subs) sub.outside(event)
  })
  on(
    window,
    'keydown',
    () => {
      top.keyboard()
      for (const sub of subs) sub.keyboard()
    },
    true,
  )
  return () => wiring.abort()
}
