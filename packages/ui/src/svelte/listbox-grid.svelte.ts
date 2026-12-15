// SPDX-License-Identifier: Apache-2.0

/**
 * Arrow, Home, End and Enter keys for a grid of `role="option"` tiles, in their rendered
 * order (the 3D model and scene browsers, the brush presets, the looks); left and right follow
 * the grid's direction (right to left, ArrowLeft is the next tile); up and down go by the
 * rendered rows.
 */
export class ListboxGrid {
  element = $state<HTMLDivElement>()
  active = $state(0)

  constructor(private readonly reveal?: (index: number) => void) {}

  private tiles() {
    return this.element?.querySelectorAll<HTMLElement>('[role="option"]')
  }

  /** the tile in the nearest rendered row above or below `from`, the closest across: rows of
   * several groups (the brush presets) need not line up or be full */
  private vertical(from: number, dir: 1 | -1): number {
    const rects = Array.from(this.tiles() ?? [], (tile) => tile.getBoundingClientRect())
    const here = rects[from]
    if (!here) return from
    let best = from
    let bestDy = Infinity
    let bestDx = Infinity
    rects.forEach((r, i) => {
      const dy = (r.top - here.top) * dir
      if (dy < 1) return
      const dx = Math.abs(r.left - here.left)
      if (dy < bestDy - 1 || (Math.abs(dy - bestDy) < 1 && dx < bestDx)) {
        best = i
        bestDy = dy
        bestDx = dx
      }
    })
    return best
  }

  focusTile(index: number, count: number) {
    if (!count) return
    this.active = Math.max(0, Math.min(count - 1, index))
    this.reveal?.(this.active)
    queueMicrotask(() => this.tiles()?.[this.active]?.focus())
  }

  onKey<T>(event: KeyboardEvent, results: readonly T[], pick: (entry: T) => void) {
    const last = results.length - 1
    let next = this.active
    // the tiles flow with the text: right to left, ArrowLeft goes on to the next one
    const back = this.element && getComputedStyle(this.element).direction === 'rtl' ? 1 : -1
    switch (event.key) {
      case 'ArrowRight':
        next -= back
        break
      case 'ArrowLeft':
        next += back
        break
      case 'ArrowDown':
        next = this.vertical(next, 1)
        break
      case 'ArrowUp':
        next = this.vertical(next, -1)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = last
        break
      case 'Enter': {
        const entry = results[this.active]
        if (!entry) return
        pick(entry)
        event.preventDefault()
        return
      }
      default:
        return
    }
    this.focusTile(next, results.length)
    event.preventDefault()
  }
}
