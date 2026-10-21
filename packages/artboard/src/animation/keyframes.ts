// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { TransitionEffect } from '../types'
import { cssEasing } from './easing'
import { TRANSITIONS, PLAYED_TRANSITIONS } from './effects/transitions'
import { withEnds, type MotionFrame } from './frame'
import { fnv1a } from './random'
import type { MotionLevel } from './reduce'

/** a frame as CSS declarations (the player writes the same, player.ts css) */
export function frameCss(f: MotionFrame, base = 1): Record<string, string> {
  const r = (n: number) => Math.round(n * 1e4) / 1e4
  const out: Record<string, string> = {}
  if (f.opacity !== undefined) out.opacity = String(r(f.opacity * base))
  const len = (px?: number, pct?: number) =>
    pct ? (px ? `calc(${r(pct)}% + ${r(px)}px)` : `${r(pct)}%`) : `${r(px || 0)}px`
  if (f.x !== undefined || f.y !== undefined || f.xp !== undefined || f.yp !== undefined)
    out.translate = `${len(f.x, f.xp)} ${len(f.y, f.yp)}`
  if (f.scale !== undefined) out.scale = String(r(f.scale))
  if (f.rotate !== undefined) out.rotate = `${r(f.rotate)}deg`
  if (f.inset) out['clip-path'] = `inset(${f.inset.map((n) => `${r(n)}%`).join(' ')})`
  if (f.circle)
    out['clip-path'] = `circle(${r(f.circle[0])}% at ${r(f.circle[1])}% ${r(f.circle[2])}%)`
  // batch 1, part 1 (docs/spec/motion.md, 9.7)
  if (f.stretch !== undefined) {
    const k = f.scale ?? 1
    out.scale = `${r(k / f.stretch)} ${r(k * f.stretch)}`
  }
  if (f.polygon) {
    const xy: string[] = []
    for (let i = 0; i + 1 < f.polygon.length; i += 2)
      xy.push(`${r(f.polygon[i]!)}% ${r(f.polygon[i + 1]!)}%`)
    out['clip-path'] = `polygon(${xy.join(',')})`
  }
  const filter: string[] = []
  if (f.lift !== undefined)
    filter.push(
      `drop-shadow(0 ${r(f.lift * 0.6)}px ${r(f.lift)}px rgba(0,0,0,${r(Math.min(0.28, f.lift * 0.02))}))`,
    )
  if (f.plates) {
    const [dx, dy] = f.plates
    const a = r(Math.min(0.55, Math.hypot(dx, dy) / 12))
    filter.push(
      `drop-shadow(${r(dx)}px ${r(dy)}px 0 rgba(255,72,176,${a}))`,
      `drop-shadow(${r(-dx)}px ${r(-dy)}px 0 rgba(0,120,191,${a}))`,
    )
  }
  if (filter.length) out.filter = filter.join(' ')
  return out
}

const declarations = (css: Record<string, string>) =>
  Object.entries(css)
    .map(([k, v]) => `${k}:${v}`)
    .join(';')

/** the page transitions' keyframes (effects/transitions.ts) as CSS */
const TRANSITION_CSS = Object.values(TRANSITIONS)
  .map((tr) => {
    const frames = withEnds(tr.keyframes!({} as never))
    const stops = frames.map((f) => `${Math.round(f.o * 100)}%{${declarations(frameCss(f))}}`)
    return `@keyframes artboard-tr-${tr.id}{${stops.join('')}}`
  })
  .join('\n')

/** The hidden state of elements waiting for their entrance, and the page transitions. */
export const ANIMATION_CSS = `
.artboard-anim-hidden{opacity:0!important;pointer-events:none}
@media print{.artboard-anim-hidden{opacity:1!important}}
${TRANSITION_CSS}
`

/**
 * CSS `animation` value for a page transition. `random` picks one from `seed` (the page
 * and how many times the show has started, docs/spec/motion.md, 1.7); Morph outside the
 * show is a fade. Reduced motion: a 200 ms fade; off: none.
 */
export function transitionAnimation(
  effect: TransitionEffect,
  duration: number,
  level: MotionLevel = 'full',
  seed = '',
): string {
  if (level === 'off') return 'none'
  if (level === 'reduced') return 'artboard-tr-fade 200ms linear both'
  const played =
    effect === 'random'
      ? PLAYED_TRANSITIONS[fnv1a(seed) % PLAYED_TRANSITIONS.length]!
      : effect === 'morph'
        ? 'fade'
        : effect
  const tr = TRANSITIONS[played] ?? TRANSITIONS.fade!
  return `artboard-tr-${tr.id} ${duration}ms ${cssEasing(tr.easing as string) ?? 'linear'} both`
}
