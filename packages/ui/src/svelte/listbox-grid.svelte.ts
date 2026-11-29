// SPDX-License-Identifier: Apache-2.0

/**
 * Arrow, Home, End and Enter keys for a grid of `role="option"` tiles, in their rendered
 * order (the 3D model and scene browsers); columns are counted from the first row.
 */
export class ListboxGrid {
  element = $state<HTMLDivElement>()
  active = $state(0)

  constructor(private readonly reveal?: (index: number) => void) {}

  private tiles() {
    return this.element?.querySelectorAll<HTMLElement>('[role="option"]')
  }

  private columns(): number {
    const tiles = Array.from(this.tiles() ?? [])
    const top = tiles[0]?.getBoundingClientRect().top
    return Math.max(1, tiles.filter((tile) => tile.getBoundingClientRect().top === top).length)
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
    switch (event.key) {
      case 'ArrowRight':
        next++
        break
      case 'ArrowLeft':
        next--
        break
      case 'ArrowDown':
        next += this.columns()
        break
      case 'ArrowUp':
        next -= this.columns()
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
