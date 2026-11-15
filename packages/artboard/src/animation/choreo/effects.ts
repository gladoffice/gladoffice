// SPDX-License-Identifier: Apache-2.0
// The effect catalogue as the choreographer sees it (docs/spec/motion.md, 7): what is
// registered, and an effect choice made concrete with its fallback.
import type { ElementAnimation } from '../../types'
import EFFECT_DATA from '../data/motion-effects.json' with { type: 'json' }
import { EFFECTS } from '../effects/index'
import { TRANSITIONS } from '../effects/transitions'
import { specId, type EffectSpec } from '../families'

// ── the effect catalogue as v2 sees it (data/motion-effects.json)

export type Kind = 'element' | 'transition' | 'camera'
export interface EffectRow {
  kind: string
  ms: number
  fallback: null | string | { effect: string; params?: Record<string, unknown> }
  directional?: boolean
  axis?: boolean
  material?: boolean
  overlay?: boolean
}
export const ROWS = (EFFECT_DATA as unknown as { effects: Record<string, EffectRow> }).effects
export const rowOf = (id: string, kind: Kind) => ROWS[kind === 'transition' ? `t:${id}` : id]

/** is an id registered in the engine, as an element effect, a transition or a camera move */
export function isRegistered(id: string, kind: Kind): boolean {
  if (kind === 'transition') return id in TRANSITIONS || id === 'morph' || id === 'random'
  const e = EFFECTS[id]
  if (!e) return false
  return kind === 'camera' ? e.kind === 'camera' : e.kind !== 'camera' && e.kind !== 'transition'
}

/** what the choreographer asks whether an id is there */
export type Registered = (id: string, kind: Kind) => boolean
/** plans as if every effect of the catalogue were built ("later" reports, golden plans) */
export const everyEffect: Registered = () => true

/** an effect choice made concrete: what is written, and what was meant */
export interface Resolved {
  effect: string
  params?: Record<string, number | string | boolean>
  duration: number
  easing?: string
  /** a text effect's segments (ElementAnimation.split), as the plan asked */
  split?: ElementAnimation['split']
  /** the id the plan asked for (the fallback's origin) */
  intended: string
}

type Params = Record<string, number | string | boolean>
const plainParams = (p: Record<string, unknown> | undefined): Params | undefined => {
  if (!p) return undefined
  const out: Params = {}
  for (const [k, v] of Object.entries(p))
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v
  return Object.keys(out).length ? out : undefined
}

export interface ResolveContext {
  /** a directional effect's side (material reveals, wipes, draw-on) */
  from?: 'left' | 'right' | 'top' | 'bottom'
  /** an axis effect's axis and reading direction (grid-slide, block-slam, smear-in) */
  rtl?: boolean
  vertical?: boolean
}

/**
 * An effect choice as written: the id when the registry has it (its parameters kept only
 * where the effect declares them), else its fallback chain; `null` when nothing plays
 * (a loop, hover or overlay not built yet).
 */
export function resolveEffect(
  spec: EffectSpec,
  kind: Kind,
  registered: Registered,
  ctx: ResolveContext = {},
  ms?: number,
): Resolved | null {
  const intended = specId(spec)
  const own: {
    params?: Record<string, unknown>
    ms?: number
    easing?: string
    split?: Resolved['split']
  } = typeof spec === 'string' ? {} : spec
  let id = intended
  let params = plainParams(own.params)
  const duration = ms ?? own.ms ?? rowOf(intended, kind)?.ms ?? 600
  for (let hop = 0; hop < 4; hop++) {
    if (registered(id, kind)) {
      // a built effect takes only the parameters it declares (it may have landed with other
      // names); a planned one ("later" reports) keeps the plan's
      const built = kind !== 'transition' && registered !== everyEffect ? EFFECTS[id] : undefined
      const knows = (k: string) => !built || Object.keys(built.params ?? {}).includes(k)
      if (params && kind !== 'transition')
        params = plainParams(Object.fromEntries(Object.entries(params).filter(([k]) => knows(k))))
      if (ctx.from && (id === 'wipe' || rowOf(id, kind)?.directional) && kind === 'element')
        if (knows('from') && ctx.from !== 'left') params = { ...params, from: ctx.from }
      // `split` is the element animation's own field, not a parameter
      const split = id === intended ? (own.split ?? own.params?.split) : undefined
      return {
        effect: id,
        ...(params && kind !== 'transition' ? { params } : {}),
        duration,
        ...(own.easing ? { easing: own.easing } : {}),
        ...(split === 'line' || split === 'word' || split === 'grapheme' ? { split } : {}),
        intended,
      }
    }
    const row = rowOf(id, kind)
    const fb = row?.fallback
    if (!fb) return null
    const axisFly = row?.axis
    id = typeof fb === 'string' ? fb : fb.effect
    params = typeof fb === 'string' ? undefined : plainParams(fb.params)
    if (axisFly && id.startsWith('fly-'))
      id = ctx.vertical ? 'fly-up' : ctx.rtl ? 'fly-right' : 'fly-left'
  }
  return null
}
