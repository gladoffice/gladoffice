// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { TransitionEffect } from '../types'
import { cssEasing } from './easing'
import { KITSCH_TRANSITIONS, TRANSITIONS, PLAYED_TRANSITIONS } from './effects/transitions'
import { BATCH2_TRANSITIONS } from './effects/transitions-b2'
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
  if (f.scale !== undefined || f.squash !== undefined) {
    const k = f.scale ?? 1
    out.scale = f.squash === undefined ? String(r(k)) : `${r(k / f.squash)} ${r(k * f.squash)}`
  }
  if (f.rotate !== undefined) out.rotate = `${r(f.rotate)}deg`
  // batch 2: a turn in perspective (docs/spec/motion.md, 9.10)
  if (f.rx !== undefined || f.ry !== undefined)
    out.transform = `perspective(${r(f.pz ?? 1600)}px) rotateX(${r(f.rx ?? 0)}deg) rotateY(${r(f.ry ?? 0)}deg)`
  if (f.inset) out['clip-path'] = `inset(${f.inset.map((n) => `${r(n)}%`).join(' ')})`
  if (f.circle)
    out['clip-path'] = `circle(${r(f.circle[0])}% at ${r(f.circle[1])}% ${r(f.circle[2])}%)`
  if (f.polygon) {
    const pts: string[] = []
    for (let i = 0; i + 1 < f.polygon.length; i += 2)
      pts.push(`${r(f.polygon[i]!)}% ${r(f.polygon[i + 1]!)}%`)
    out['clip-path'] = `polygon(${pts.join(',')})`
  }
  // one CSS filter from every field that draws through it (the player writes the same)
  const filter: string[] = []
  if ([f.blur, f.saturate, f.contrast, f.hue].some((v) => v !== undefined))
    filter.push(
      `blur(${r(f.blur ?? 0)}px) saturate(${r(f.saturate ?? 1)}) contrast(${r(f.contrast ?? 1)}) hue-rotate(${r(f.hue ?? 0)}deg)`,
    )
  // batch 1, part 1 (docs/spec/motion.md, 9.7)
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

/** the keyframes of page transitions (effects/transitions.ts) as CSS: those named, else all */
export function transitionCss(ids: readonly string[] = Object.keys(TRANSITIONS)): string {
  return ids
    .flatMap((id) => (TRANSITIONS[id] ? [TRANSITIONS[id]] : []))
    .map((tr) => {
      const frames = withEnds(tr.keyframes!({} as never))
      // a 3-D turn about an edge (batch 2)
      const origin = tr.origin ? `;transform-origin:${tr.origin}` : ''
      const stops = frames.map(
        (f) => `${Math.round(f.o * 1000) / 10}%{${declarations(frameCss(f))}${origin}}`,
      )
      return `@keyframes artboard-tr-${tr.id}{${stops.join('')}}`
    })
    .join('\n')
}

// print shows everything (docs/spec/motion.md, 6.1)
const HIDDEN_CSS =
  '.artboard-anim-hidden{opacity:0!important;pointer-events:none}@media print{.artboard-anim-hidden{opacity:1!important}}'

/** The hidden state of elements waiting for their entrance, and the page transitions. */
export const ANIMATION_CSS = `
${HIDDEN_CSS}
${transitionCss()}
`

/**
 * What an export carries (docs/spec/motion.md, 9.8): the hidden state and the transitions,
 * the kitsch and batch-2 ones (large keyframes) only when its pages use them (`used`: their CSS
 * animation values).
 */
export function exportAnimationCss(used: readonly (string | undefined)[] = []): string {
  // the kitsch and batch-2 transitions only when used
  const onDemand = [...KITSCH_TRANSITIONS, ...Object.keys(BATCH2_TRANSITIONS)]
  const kitsch = onDemand.filter((id) => used.some((v) => v?.startsWith(`artboard-tr-${id} `)))
  const plain = Object.keys(TRANSITIONS).filter((id) => !onDemand.includes(id))
  return `
${HIDDEN_CSS}
${transitionCss([...plain, ...kitsch])}
`
}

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
