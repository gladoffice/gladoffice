// SPDX-License-Identifier: Apache-2.0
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

/** Shows an auto popover (Escape and a press outside close it); before `fitOverlay`, which measures it. */
export function showPopover(node: HTMLElement) {
  node.showPopover()
}
