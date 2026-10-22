// SPDX-License-Identifier: Apache-2.0
// The cursor trail of exported websites (docs/spec/motion.md, 9.8): stars follow a fine
// pointer over the element and fade. Its own module, carried only by a page with a cursor
// trail (shells.ts), so the base runtime stays within its budget (1.8).
import type { Step, Timeline } from './timeline'

type Star = NonNullable<Step['pieces']>[number]

/**
 * Stars beside the pointer as it moves over `nodes`: one every 50 ms at most, twelve alive
 * at most, each playing `star`'s keyframes for `duration` ms and then gone.
 *
 * Self-contained on purpose: it is serialized with toString() into exported HTML.
 */
export function artboardTrail(nodes: HTMLElement[], star: Star, duration: number, fine: boolean) {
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
      if (typeof i.animate !== 'function') return void setTimeout(gone, duration)
      const kf = star.kf.map((f) => ({
        offset: f.o,
        opacity: String(f.opacity === undefined ? 1 : f.opacity),
        scale: String(f.scale === undefined ? 1 : f.scale),
        rotate: (f.rotate || 0) + 'deg',
        translate: '0px ' + (f.y || 0) + 'px',
      }))
      i.animate(kf, { duration, fill: 'forwards' }).onfinish = gone
    })
}

/** the trail's source, embedded in exported HTML as `motionTrail` */
export const TRAIL_SOURCE = `var motionTrail = ${artboardTrail.toString()};`

/** does a page's timeline have a cursor trail */
export const trailNeeded = (t: Pick<Timeline, 'hover'>) =>
  (t.hover || []).some((s) => s.effect === 'cursor-trail')
