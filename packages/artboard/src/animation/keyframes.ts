// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { TransitionEffect } from '../types'
import { cssEasing } from './easing'
import { KITSCH_TRANSITIONS, TRANSITIONS, PLAYED_TRANSITIONS } from './effects/transitions'
import { BATCH2_TRANSITIONS } from './effects/transitions-b2'
import { BATCH3_TRANSITIONS, CT_BOX, formOf, TRANSITION_FORMS } from './effects/transitions-b3'
import { withEnds, type MotionFrame } from './frame'
import { fnv1a } from './random'
import type { MotionLevel } from './reduce'
import type { MotionEffect, ParamValue } from './registry'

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
  // batch 1, part 2's brightness, grayscale and sepia first, as the player writes them (9.12)
  if (f.bright !== undefined || f.gray !== undefined || f.sepia !== undefined)
    filter.push(
      `brightness(${r(f.bright ?? 1)}) grayscale(${r(f.gray ?? 0)}) sepia(${r(f.sepia ?? 0)})`,
    )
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

/** a transition, or a played form of one (batch 3's axes and back forms), by its CSS name */
function played(name: string): { tr: MotionEffect; params: Record<string, ParamValue> } | null {
  const form = TRANSITION_FORMS[name]
  const tr = TRANSITIONS[form ? form.id : name]
  return tr ? { tr, params: form ? form.params : {} } : null
}

/**
 * The keyframes of page transitions (effects/transitions.ts) and their played forms as
 * CSS: those named, else all transitions. `container-transform` reads its first box from
 * `--ct-t`, `--ct-r`, `--ct-b` and `--ct-l` (docs/spec/motion.md, 9.12).
 */
export function transitionCss(ids: readonly string[] = Object.keys(TRANSITIONS)): string {
  return ids
    .flatMap((name) => {
      const p = played(name)
      return p ? [{ name, ...p }] : []
    })
    .map(({ name, tr, params }) => {
      const frames = withEnds(tr.keyframes!({ params } as never))
      // a 3-D turn about an edge (batch 2)
      const origin = tr.origin ? `;transform-origin:${tr.origin}` : ''
      const stops = frames.map((f) => {
        const css = frameCss(f)
        if (name === 'container-transform' && f.o === 0)
          css['clip-path'] =
            `inset(${['t', 'r', 'b', 'l'].map((k, i) => `var(--ct-${k},${CT_BOX[i]}%)`).join(' ')})`
        return `${Math.round(f.o * 1000) / 10}%{${declarations(css)}${origin}}`
      })
      return `@keyframes artboard-tr-${name}{${stops.join('')}}`
    })
    .join('\n')
}

// print shows everything (docs/spec/motion.md, 6.1)
const HIDDEN_CSS =
  '.artboard-anim-hidden{opacity:0!important;pointer-events:none}@media print{.artboard-anim-hidden{opacity:1!important}}'

/** The hidden state of elements waiting for their entrance, and the page transitions. */
export const ANIMATION_CSS = `
${HIDDEN_CSS}
${transitionCss([...Object.keys(TRANSITIONS), ...Object.keys(TRANSITION_FORMS)])}
`

/** the transitions (and played forms) an export carries only when it plays them */
const ON_DEMAND = [
  ...KITSCH_TRANSITIONS,
  ...Object.keys(BATCH2_TRANSITIONS),
  ...Object.keys(BATCH3_TRANSITIONS),
  ...Object.keys(TRANSITION_FORMS),
]

/**
 * What an export carries (docs/spec/motion.md, 9.8): the hidden state and the transitions,
 * the kitsch and batch-2 ones (large keyframes) only when its pages use them (`used`: their CSS
 * animation values).
 */
export function exportAnimationCss(used: readonly (string | undefined)[] = []): string {
  // the kitsch, batch-2 and batch-3 transitions (and batch 3's forms) only when used
  const onDemand = ON_DEMAND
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
  /** the page transition's params (batch 3: `shared-axis`'s `axis`) */
  params: Record<string, ParamValue> = {},
): string {
  if (level === 'off') return 'none'
  if (level === 'reduced') return 'artboard-tr-fade 200ms linear both'
  const name = TRANSITIONS[playedTransition(effect, seed)]
    ? formOf(playedTransition(effect, seed), params)!
    : 'fade'
  return `artboard-tr-${name} ${duration}ms ${easingOf(name)} both`
}

/** the transition `effect` plays: `random` picks one from `seed`, Morph outside the show fades */
export function playedTransition(effect: TransitionEffect, seed = ''): string {
  return effect === 'random'
    ? PLAYED_TRANSITIONS[fnv1a(seed) % PLAYED_TRANSITIONS.length]!
    : effect === 'morph'
      ? 'fade'
      : effect
}

/** a played form's CSS easing */
const easingOf = (name: string) => cssEasing(played(name)?.tr.easing as string) ?? 'linear'

/**
 * A screen's arrivals (docs/spec/motion.md, 9.12): the keyframes of the forms its links
 * bring that the head does not always carry, and a class for each, whose time is
 * `--arrive-ms`.
 */
export function arrivalCss(forms: readonly string[]): string {
  const known = [...new Set(forms)].filter((f) => played(f))
  if (!known.length) return ''
  return [
    transitionCss(known.filter((f) => ON_DEMAND.includes(f))),
    ...known.map(
      (f) =>
        `[data-artboard-page].artboard-arrive-${f}{animation:artboard-tr-${f} var(--arrive-ms,300ms) ${easingOf(f)} both}`,
    ),
  ]
    .filter(Boolean)
    .join('\n')
}
