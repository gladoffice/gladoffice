// SPDX-License-Identifier: Apache-2.0
// Scroll and hover for exported websites and apps (docs/spec/motion.md, 6.2 and 6.3): a
// scroll step follows its band's passage through the viewport, a hover step plays while
// the pointer or keyboard focus is on its element and plays back when it leaves.
import type { Player } from './player'
import type { Timeline } from './timeline'

export interface Hooks {
  /**
   * the page is drawn at scale `k` inside `frame`: re-measure (on load and resize only);
   * `at` places a point of the page below the scroll module's pins (scroll.ts)
   */
  fit(k: number, at?: (y: number) => number): void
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
    const nodes: HTMLElement[] = Array.prototype.filter.call(
      frame.querySelectorAll('[data-el-id]'),
      (n: HTMLElement) => n.getAttribute('data-el-id') === s.id,
    )
    // stars follow a fine pointer over the element and fade (docs/spec/motion.md, 9.8)
    const star = s.effect === 'cursor-trail' && s.pieces ? s.pieces[0] : null
    if (star) {
      let last = 0
      let alive = 0
      for (const n of nodes)
        n.addEventListener('pointermove', (e) => {
          const now = e.timeStamp
          if (!fine || alive >= 12 || now - last < 50) return
          last = now
          const i = document.createElement('i')
          i.setAttribute('aria-hidden', 'true')
          i.style.cssText =
            'position:fixed;pointer-events:none;z-index:2147483647;clip-path:polygon(50% 0,61% 39%,100% 50%,61% 61%,50% 100%,39% 61%,0 50%,39% 39%)'
          i.style.left = e.clientX + star.x + 'px'
          i.style.top = e.clientY + star.y + 'px'
          i.style.width = star.w + 'px'
          i.style.height = star.h + 'px'
          i.style.background = star.color || 'currentColor'
          document.body.appendChild(i)
          alive++
          const gone = () => {
            if (i.parentNode) {
              i.parentNode.removeChild(i)
              alive--
            }
          }
          if (typeof i.animate !== 'function') return void setTimeout(gone, s.duration)
          const kf = star.kf.map((f) => ({
            offset: f.o,
            opacity: String(f.opacity === undefined ? 1 : f.opacity),
            scale: String(f.scale === undefined ? 1 : f.scale),
            rotate: (f.rotate || 0) + 'deg',
            translate: '0px ' + (f.y || 0) + 'px',
          }))
          i.animate(kf, { duration: s.duration, fill: 'forwards' }).onfinish = gone
        })
      continue
    }
    const anims = player.animations(s)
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
      // a press plays on pointer down, Enter or Space, and back on release (9.12)
      if (s.effect === 'tap-press') {
        const up = () => go(false)
        n.addEventListener('pointerdown', () => go(true))
        n.addEventListener('pointerup', up)
        n.addEventListener('pointercancel', up)
        n.addEventListener('pointerleave', up)
        n.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') go(true)
        })
        n.addEventListener('keyup', up)
        continue
      }
      if (fine) {
        n.addEventListener('pointerenter', (e) => go(true, sideOf(n, e)))
        n.addEventListener('pointerleave', () => go(false))
      }
      // a tilt turns towards the pointer (docs/spec/motion.md, 9.11)
      const tilt = s.effect === 'hover-tilt' && s.kf ? s.kf[s.kf.length - 1]! : null
      if (tilt && fine)
        n.addEventListener('pointermove', (e) => {
          const b = n.getBoundingClientRect()
          const k = 2 * (tilt.rx || 0)
          const x = ((e.clientX - b.left) / b.width - 0.5) * k
          const y = ((b.top - e.clientY) / b.height + 0.5) * k
          for (const a of anims) {
            if (part(a)) continue
            const f = (a.effect as KeyframeEffect).getKeyframes()
            // as the player writes a turn in perspective
            f[f.length - 1]!.transform =
              'perspective(' +
              (tilt.pz || 1600) +
              'px) ' +
              n.style.transform +
              ' rotateX(' +
              y +
              'deg) rotateY(' +
              x +
              'deg)'
            ;(a.effect as KeyframeEffect).setKeyframes(f)
          }
        })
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

  // a compare the viewer drags (slider-reveal, docs/spec/motion.md, 9.13): the divider at
  // the pointer, or moved by the arrow keys; the picture's edge follows
  for (const s of timeline.auto.concat(...timeline.clicks)) {
    if (!s.drag) continue
    const k0 = s.kf && s.kf[0]
    const right = !!(k0 && k0.inset && k0.inset[3] > 0)
    for (const n of Array.prototype.filter.call(
      frame.querySelectorAll('[data-el-id]'),
      (x: HTMLElement) => x.getAttribute('data-el-id') === s.id,
    ) as HTMLElement[]) {
      const handle = n.querySelector('[data-motion-part="handle"]') as HTMLElement | null
      // where the divider is, 0–1 from the left; the picture is whole until it moves
      let v = right ? 0 : 1
      let down = false
      const stop = (x: HTMLElement) => {
        if (x.getAnimations) for (const a of x.getAnimations()) a.cancel()
      }
      const set = (f: number) => {
        v = Math.min(1, Math.max(0, f))
        stop(n)
        const cut = Math.round((right ? v : 1 - v) * 1000) / 10 + '%'
        n.style.clipPath = right ? 'inset(0 0 0 ' + cut + ')' : 'inset(0 ' + cut + ' 0 0)'
        if (handle) {
          stop(handle)
          handle.style.opacity = '1'
          handle.style.translate = v * n.offsetWidth + 'px 0'
        }
        n.setAttribute('aria-valuenow', String(Math.round(v * 100)))
      }
      const at = (e: PointerEvent) => {
        const b = n.getBoundingClientRect()
        set((e.clientX - b.left) / (b.width || 1))
      }
      n.setAttribute('tabindex', '0')
      n.setAttribute('role', 'slider')
      n.setAttribute('aria-valuemin', '0')
      n.setAttribute('aria-valuemax', '100')
      const name = n.getAttribute('data-name')
      if (name) n.setAttribute('aria-label', name)
      n.style.touchAction = 'pan-y'
      n.style.cursor = 'ew-resize'
      n.addEventListener('pointerenter', () => set(v))
      n.addEventListener('focus', () => set(v))
      n.addEventListener('pointerdown', (e) => {
        down = true
        if (n.setPointerCapture) n.setPointerCapture(e.pointerId)
        at(e)
      })
      n.addEventListener('pointermove', (e) => {
        if (down) at(e)
      })
      for (const end of ['pointerup', 'pointercancel'])
        n.addEventListener(end, () => (down = false))
      n.addEventListener('keydown', (e) => {
        const step = { ArrowLeft: -0.05, ArrowRight: 0.05, Home: -1, End: 1 }[e.key]
        if (step === undefined) return
        e.preventDefault()
        set(v + step)
      })
    }
  }

  return {
    fit(k, at) {
      vh = window.innerHeight
      const top = frame.getBoundingClientRect().top + window.scrollY
      for (const it of items) {
        const range = it.s.range || { top: 0, height: 0 }
        it.top = top + (at ? at(range.top) : range.top) * k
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
