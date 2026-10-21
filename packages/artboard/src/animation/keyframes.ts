// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { TransitionEffect } from '../types'
import { cssEasing } from './easing'
import { KITSCH_TRANSITIONS, TRANSITIONS, PLAYED_TRANSITIONS } from './effects/transitions'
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
  if (f.inset) out['clip-path'] = `inset(${f.inset.map((n) => `${r(n)}%`).join(' ')})`
  if (f.circle)
    out['clip-path'] = `circle(${r(f.circle[0])}% at ${r(f.circle[1])}% ${r(f.circle[2])}%)`
  if (f.polygon) {
    const pts: string[] = []
    for (let i = 0; i + 1 < f.polygon.length; i += 2)
      pts.push(`${r(f.polygon[i]!)}% ${r(f.polygon[i + 1]!)}%`)
    out['clip-path'] = `polygon(${pts.join(',')})`
  }
  if ([f.blur, f.saturate, f.contrast, f.hue].some((v) => v !== undefined))
    out.filter = `blur(${r(f.blur ?? 0)}px) saturate(${r(f.saturate ?? 1)}) contrast(${r(f.contrast ?? 1)}) hue-rotate(${r(f.hue ?? 0)}deg)`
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
      const stops = frames.map(
        (f) => `${Math.round(f.o * 1000) / 10}%{${declarations(frameCss(f))}}`,
      )
      return `@keyframes artboard-tr-${tr.id}{${stops.join('')}}`
    })
    .join('\n')
}

const HIDDEN_CSS = '.artboard-anim-hidden{opacity:0!important;pointer-events:none}'

/** The hidden state of elements waiting for their entrance, and the page transitions. */
export const ANIMATION_CSS = `
${HIDDEN_CSS}
${transitionCss()}
`

/**
 * What an export carries (docs/spec/motion.md, 9.8): the hidden state and the transitions,
 * the kitsch ones (large keyframes) only when its pages use them (`used`: their CSS
 * animation values).
 */
export function exportAnimationCss(used: readonly (string | undefined)[] = []): string {
  const kitsch = KITSCH_TRANSITIONS.filter((id) =>
    used.some((v) => v?.startsWith(`artboard-tr-${id} `)),
  )
  const plain = Object.keys(TRANSITIONS).filter((id) => !KITSCH_TRANSITIONS.includes(id))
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
