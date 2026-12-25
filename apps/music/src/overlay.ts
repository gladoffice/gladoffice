// SPDX-License-Identifier: Apache-2.0
import { isComposing } from '@gladoffice/ui/composing'
import { keepFocus } from '@gladoffice/ui/keep-focus'

/** Place an opened music overlay inside the viewport, above its anchor when needed. */
export function fitOverlay(node: HTMLElement, anchor: { x: number; y: number; gap?: number }) {
  const place = () => {
    const rect = node.getBoundingClientRect()
    const width = Math.min(rect.width, window.innerWidth - 16)
    const height = Math.min(rect.height, window.innerHeight - 16)
    const gap = anchor.gap ?? 0
    const below = anchor.y + gap
    const top = below + height <= window.innerHeight - 8 ? below : anchor.y - gap - height
    // The shell's contained editor page is the fixed overlay's coordinate origin.
    node.style.left = '0px'
    node.style.top = '0px'
    const origin = node.getBoundingClientRect()
    node.style.left = `${Math.max(8, Math.min(anchor.x, window.innerWidth - 8 - width)) - origin.left}px`
    node.style.top = `${Math.max(8, Math.min(top, window.innerHeight - 8 - height)) - origin.top}px`
  }
  const observer = new ResizeObserver(place)
  observer.observe(node)
  window.addEventListener('resize', place)
  place()
  return {
    update(next: typeof anchor) {
      anchor = next
      place()
    },
    destroy() {
      observer.disconnect()
      window.removeEventListener('resize', place)
    },
  }
}

/** Shows a popover; before `fitOverlay`, which measures it. */
export function showPopover(node: HTMLElement) {
  node.showPopover()
}

/** A popover far from its button in the page: the keyboard goes in, and back when it goes. */
export function holdFocus(node: HTMLElement) {
  const opener = document.activeElement
  ;(node.querySelector<HTMLElement>('input:checked') ?? node).focus()
  return {
    destroy() {
      if (document.activeElement === document.body) (opener as HTMLElement | null)?.focus()
    },
  }
}

/**
 * For a manual popover holding the user's work (a chord being typed, a take): Escape and a
 * press elsewhere in the music editor close it. The shell's own controls (Home, another
 * tab) lie outside the editor, so leaving the tab never does (docs/spec/shell.md,
 * Background tabs rest); an auto popover would light-dismiss on those presses too. A press
 * on an element matching `keep` (the button that toggles it) is left to that element.
 */
export function closeInEditor(node: HTMLElement, options: { close: () => void; keep?: string }) {
  let { close, keep } = options
  // Stop, Record again: the popover's next step takes the button away
  const letGo = keepFocus(node)
  const editor = node.parentElement?.closest('.gladoffice-music') ?? document.documentElement
  const within = (event: Event, element: Node) =>
    event.target instanceof Node && element.contains(event.target)
  const press = (event: Event) => {
    const kept = !!keep && !!(event.target as Element | null)?.closest?.(keep)
    if (within(event, editor) && !within(event, node) && !kept) close()
  }
  const escape = (event: KeyboardEvent) =>
    event.key === 'Escape' && !isComposing(event) && !event.defaultPrevented
  // a key typed in the popover is heard on it (the popover may stop its keys from bubbling)
  const keyInside = (event: KeyboardEvent) => {
    if (escape(event)) close()
  }
  const keyElsewhere = (event: KeyboardEvent) => {
    if (escape(event) && within(event, editor) && !within(event, node)) close()
  }
  window.addEventListener('pointerdown', press, true)
  window.addEventListener('keydown', keyElsewhere)
  node.addEventListener('keydown', keyInside)
  return {
    update(next: typeof options) {
      ;({ close, keep } = next)
    },
    destroy() {
      letGo()
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('keydown', keyElsewhere)
      node.removeEventListener('keydown', keyInside)
    },
  }
}
