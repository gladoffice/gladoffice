// SPDX-License-Identifier: Apache-2.0
// Scroll and hover for exported websites and apps (docs/spec/motion.md, 6.2 and 6.3): a
// scroll step follows its band's passage through the viewport, a hover step plays while
// the pointer or keyboard focus is on its element and plays back when it leaves.
import type { Player } from './player'
import type { Timeline } from './timeline'

export interface Hooks {
  /** the page is drawn at scale `k` inside `frame`: re-measure (on load and resize only) */
  fit(k: number): void
}

/**
 * Binds the timeline's scroll and hover steps inside `frame`, through `player`'s
 * animations. Scroll uses the browser's scroll-driven animations (a view timeline on an
 * unscaled stand-in for each band, placed in the document) where it has them and a fine
 * pointer; elsewhere one
 * scroll position a frame sets the animations' time (touch: half the move). No layout is
 * read while scrolling.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML, so it
 * must not reference anything outside its own body.
 */
export function artboardHooks(frame: HTMLElement, player: Player, timeline: Timeline): Hooks {
  const fine = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches
  const View = (globalThis as unknown as { ViewTimeline?: new (o: object) => AnimationTimeline })
    .ViewTimeline
  const native = fine && typeof View === 'function'
  const items = (timeline.scroll || []).map((s) => {
    const anims = player.animations(s)
    let proxy: HTMLElement | null = null
    if (native && View && s.range) {
      proxy = document.createElement('div')
      proxy.setAttribute('aria-hidden', 'true')
      proxy.style.cssText =
        'position:absolute;left:0;width:1px;visibility:hidden;pointer-events:none'
      // in the document, not the frame: a clipped frame is a scroll container of its own
      document.body.appendChild(proxy)
      const view = new View({ subject: proxy, axis: 'block' })
      for (const a of anims) {
        a.timeline = view
        a.play()
      }
    }
    return { s, anims, proxy, top: 0, height: 0 }
  })
  let vh = window.innerHeight
  let queued = 0
  const scrolled = () => {
    queued = 0
    const y = window.scrollY
    for (const it of items) {
      if (it.proxy) continue
      const p = Math.min(1, Math.max(0, (y + vh - it.top) / (vh + it.height || 1)))
      // touch devices: half the move
      const q = fine ? p : 0.5 + (p - 0.5) * 0.5
      for (const a of it.anims) a.currentTime = q * it.s.duration
    }
  }
  if (items.some((it) => !it.proxy))
    addEventListener(
      'scroll',
      () => {
        if (!queued)
          queued =
            typeof requestAnimationFrame === 'function'
              ? requestAnimationFrame(scrolled)
              : (setTimeout(scrolled, 16) as unknown as number)
      },
      { passive: true },
    )

  for (const s of timeline.hover || []) {
    const anims = player.animations(s)
    const nodes: HTMLElement[] = Array.prototype.filter.call(
      frame.querySelectorAll('[data-el-id]'),
      (n: HTMLElement) => n.getAttribute('data-el-id') === s.id,
    )
    /** an animation's part (docs/spec/motion.md, 9.7), or '' for the element itself */
    const part = (a: Animation) =>
      ((a.effect as KeyframeEffect | null)?.target as HTMLElement | null)?.getAttribute?.(
        'data-motion-part',
      ) || ''
    // 160 ms in, 240 ms out (6.2)
    const go = (on: boolean, side?: string) => {
      for (const a of anims) {
        const p = part(a)
        // an underline leaves to the right
        if (p === 'mark')
          ((a.effect as KeyframeEffect).target as HTMLElement).style.backgroundPosition = on
            ? '0 0'
            : '100% 0'
        // a fill comes in from the side the pointer entered by
        if (p === 'hover-fill' && on) {
          const hidden =
            side === 'right'
              ? '0 0 0 100%'
              : side === 'top'
                ? '0 0 100% 0'
                : side === 'bottom'
                  ? '100% 0 0 0'
                  : '0 100% 0 0'
          const frames = (a.effect as KeyframeEffect).getKeyframes()
          // only from rest: coming back mid-way keeps the side it left by
          if (!a.currentTime)
            (a.effect as KeyframeEffect).setKeyframes([
              { ...frames[0], clipPath: 'inset(' + hidden + ')' },
              { ...frames[frames.length - 1], clipPath: 'inset(0 0 0 0)' },
            ])
        }
        a.playbackRate = on ? 1 : -(2 / 3)
        a.play()
      }
    }
    /** the side of `n` nearest the pointer */
    const sideOf = (n: HTMLElement, e: PointerEvent) => {
      const b = n.getBoundingClientRect()
      const d = [
        ['left', e.clientX - b.left],
        ['right', b.right - e.clientX],
        ['top', e.clientY - b.top],
        ['bottom', b.bottom - e.clientY],
      ] as const
      return d.reduce((m, x) => (x[1] < m[1] ? x : m))[0]
    }
    for (const n of nodes) {
      if (fine) {
        n.addEventListener('pointerenter', (e) => go(true, sideOf(n, e)))
        n.addEventListener('pointerleave', () => go(false))
      }
      n.addEventListener('focusin', (e) => {
        let shown = true
        try {
          shown = (e.target as HTMLElement).matches(':focus-visible')
        } catch {
          // a browser without :focus-visible shows it on any focus
        }
        if (shown) go(true)
      })
      n.addEventListener('focusout', () => go(false))
    }
  }

  return {
    fit(k) {
      vh = window.innerHeight
      const top = frame.getBoundingClientRect().top + window.scrollY
      for (const it of items) {
        const range = it.s.range || { top: 0, height: 0 }
        it.top = top + range.top * k
        it.height = range.height * k
        if (it.proxy) {
          it.proxy.style.top = it.top + 'px'
          it.proxy.style.height = it.height + 'px'
        }
      }
      scrolled()
    },
  }
}

/** the hooks' source, embedded in exported HTML */
export const HOOKS_SOURCE = artboardHooks.toString()
