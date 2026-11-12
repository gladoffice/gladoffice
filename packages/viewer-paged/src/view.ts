// SPDX-License-Identifier: Apache-2.0
/**
 * The page view (docs/spec/viewers.md, Fixed-page documents › Page view): every page in one
 * vertical scroll, each drawn only while near the viewport (a page far away keeps its size
 * and frees its pixels), with zoom, Fit width (the default) and the keys. It knows nothing
 * of the format: pages come from a `PagedDocument`.
 */
import type { PagedDocument } from './paged'

/** space around and between pages, CSS px */
export const PAD = 16
export const GAP = 16
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]

export interface ViewState {
  /** the current page, from 1 */
  page: number
  count: number
  scale: number
  fit: boolean
}

export interface ViewOptions {
  /** the scroller's accessible name */
  label(): string
  /** a page box's accessible name */
  pageLabel(page: number): string
  /** shown in a page that could not be drawn */
  failed(): string
  onChange(state: ViewState): void
}

/** the pages within one screen of the viewport, by index */
export function pagesNear(
  tops: number[],
  heights: number[],
  scrollTop: number,
  viewport: number,
): number[] {
  const from = scrollTop - viewport
  const to = scrollTop + 2 * viewport
  const out: number[] = []
  tops.forEach((top, i) => {
    if (top + heights[i]! >= from && top <= to) out.push(i)
  })
  return out
}

interface Drawn {
  scale: number
  cleanup?: () => void
}

export class PageView {
  readonly scroller: HTMLDivElement
  private readonly inner: HTMLDivElement
  private readonly boxes: HTMLDivElement[] = []
  private tops: number[] = []
  private heights: number[] = []
  private drawn = new Map<number, Drawn>()
  private observer: ResizeObserver | undefined
  private state: ViewState

  constructor(
    root: HTMLElement,
    private readonly doc: PagedDocument,
    private readonly options: ViewOptions,
  ) {
    this.state = { page: 1, count: doc.pageCount, scale: 1, fit: true }
    this.scroller = document.createElement('div')
    this.scroller.className = 'pv-scroll'
    this.scroller.tabIndex = 0
    this.scroller.setAttribute('role', 'region')
    this.scroller.setAttribute('aria-label', options.label())
    this.inner = document.createElement('div')
    this.inner.className = 'pv-inner'
    for (let i = 0; i < doc.pageCount; i++) {
      const box = document.createElement('div')
      box.className = 'pv-page'
      box.setAttribute('role', 'group')
      box.setAttribute('aria-label', options.pageLabel(i + 1))
      // a page is document content: white, whatever the theme
      box.style.background = '#ffffff'
      this.boxes.push(box)
      this.inner.append(box)
    }
    this.scroller.append(this.inner)
    root.append(this.scroller)
    this.scroller.addEventListener('scroll', this.onScroll)
    this.scroller.addEventListener('keydown', this.onKey)
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(() => this.resize())
      this.observer.observe(this.scroller)
    }
    this.resize()
  }

  get current(): ViewState {
    return { ...this.state }
  }

  /** Fit width: the widest page fills the scroller's width */
  private fitScale(): number {
    const width = this.scroller.clientWidth
    let widest = 0
    for (let i = 0; i < this.doc.pageCount; i++)
      widest = Math.max(widest, this.doc.pageSize(i).width)
    if (!width || !widest) return 1
    return Math.max(0.05, (width - 2 * PAD) / widest)
  }

  private layout(): void {
    const { scale } = this.state
    const sizes = Array.from({ length: this.doc.pageCount }, (_, i) => this.doc.pageSize(i))
    const widest = Math.max(0, ...sizes.map((s) => s.width * scale))
    const innerWidth = Math.max(this.scroller.clientWidth, widest + 2 * PAD)
    let y = PAD
    this.tops = []
    this.heights = []
    sizes.forEach((size, i) => {
      const width = size.width * scale
      const height = size.height * scale
      const box = this.boxes[i]!
      box.style.left = `${Math.max(PAD, (innerWidth - width) / 2)}px`
      box.style.top = `${y}px`
      box.style.width = `${width}px`
      box.style.height = `${height}px`
      this.tops.push(y)
      this.heights.push(height)
      y += height + GAP
    })
    this.inner.style.width = `${innerWidth}px`
    this.inner.style.height = `${y - GAP + PAD}px`
  }

  /** draws the pages near the viewport and frees the others */
  update(): void {
    const near = new Set(
      pagesNear(
        this.tops,
        this.heights,
        this.scroller.scrollTop,
        this.scroller.clientHeight || 800,
      ),
    )
    for (const [index, drawn] of this.drawn)
      if (!near.has(index) || drawn.scale !== this.state.scale) this.free(index)
    for (const index of near) if (!this.drawn.has(index)) this.draw(index)
    const mark = this.scroller.scrollTop + (this.scroller.clientHeight || 0) * 0.3
    let page = 0
    while (page + 1 < this.tops.length && this.tops[page + 1]! <= mark) page++
    this.set({ page: page + 1 })
  }

  private draw(index: number): void {
    const entry: Drawn = { scale: this.state.scale }
    this.drawn.set(index, entry)
    const box = this.boxes[index]!
    this.doc.draw(index, box, entry.scale).then(
      (cleanup) => {
        if (this.drawn.get(index) === entry) entry.cleanup = cleanup
        else cleanup()
      },
      () => {
        if (this.drawn.get(index) !== entry) return
        const note = document.createElement('p')
        note.className = 'pv-failed'
        note.textContent = this.options.failed()
        box.append(note)
        entry.cleanup = () => note.remove()
      },
    )
  }

  private free(index: number): void {
    this.drawn.get(index)?.cleanup?.()
    this.drawn.delete(index)
  }

  private set(change: Partial<ViewState>): void {
    const next = { ...this.state, ...change }
    if (
      Object.keys(next).every(
        (k) => next[k as keyof ViewState] === this.state[k as keyof ViewState],
      )
    )
      return
    this.state = next
    this.options.onChange({ ...next })
  }

  /** the scroller's size changed: Fit width follows it */
  resize(): void {
    if (this.state.fit) this.zoomTo(this.fitScale(), true)
    else {
      this.layout()
      this.update()
    }
  }

  private zoomTo(scale: number, fit: boolean): void {
    const index = this.state.page - 1
    const old = this.state.scale
    const offset = this.tops.length ? (this.scroller.scrollTop - this.tops[index]!) / old : 0
    this.set({ scale, fit })
    this.layout()
    if (this.tops.length && old !== scale)
      this.scroller.scrollTop = this.tops[index]! + offset * scale
    this.update()
  }

  zoomIn(): void {
    const next = ZOOMS.find((z) => z > this.state.scale + 0.001) ?? ZOOMS[ZOOMS.length - 1]!
    this.zoomTo(next, false)
  }

  zoomOut(): void {
    const next = [...ZOOMS].reverse().find((z) => z < this.state.scale - 0.001) ?? ZOOMS[0]!
    this.zoomTo(next, false)
  }

  fitWidth(): void {
    this.zoomTo(this.fitScale(), true)
  }

  /** scrolls to `page` (from 1, clamped) */
  goTo(page: number): void {
    const index = Math.min(this.doc.pageCount, Math.max(1, Math.round(page) || 1)) - 1
    this.scroller.scrollTop = Math.max(0, this.tops[index]! - PAD)
    this.update()
    this.set({ page: index + 1 })
  }

  /** the accessible names again, in the UI language */
  relabel(): void {
    this.scroller.setAttribute('aria-label', this.options.label())
    this.boxes.forEach((box, i) => box.setAttribute('aria-label', this.options.pageLabel(i + 1)))
  }

  focus(): void {
    this.scroller.focus()
  }

  private onScroll = () => this.update()

  private onKey = (event: KeyboardEvent) => {
    const mod = event.ctrlKey || event.metaKey
    let handled = true
    if (mod && (event.key === '+' || event.key === '=')) this.zoomIn()
    else if (mod && event.key === '-') this.zoomOut()
    else if (mod || event.altKey) handled = false
    else if (event.key === 'PageDown') this.goTo(this.state.page + 1)
    else if (event.key === 'PageUp') this.goTo(this.state.page - 1)
    else if (event.key === 'Home') this.goTo(1)
    else if (event.key === 'End') this.goTo(this.doc.pageCount)
    else handled = false
    if (handled) event.preventDefault()
  }

  destroy(): void {
    this.observer?.disconnect()
    for (const index of [...this.drawn.keys()]) this.free(index)
    this.scroller.removeEventListener('scroll', this.onScroll)
    this.scroller.removeEventListener('keydown', this.onKey)
    this.scroller.remove()
  }
}
