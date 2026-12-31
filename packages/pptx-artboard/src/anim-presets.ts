// SPDX-License-Identifier: Apache-2.0
// PowerPoint's animations as GladOffice plays and writes them (docs/spec/pptx-mapping.md,
// Animation presets): a module of its own, so a save does not load the import, and without
// the engine's root, which the show's player (preset-player.ts) must not load.
import { effectOf } from '@gladoffice/artboard/animation/effects/index'
import { pathPoints } from '@gladoffice/artboard/animation/effects/path'
import type { AnimationEffect, ElementAnimation } from '@gladoffice/artboard/model'
import type { SlideAnimation } from '@gladoffice/pptx-engine'
import {
  ANIM_PRESET_KINDS,
  animOptionPicks,
  animPresetOf,
  animVariantsById,
  motionPathPresetOf,
  shiftMotionPath,
} from '@gladoffice/pptx-engine/anim-presets'
import { round } from './import-context'

type Kind = SlideAnimation['effect']
type Params = NonNullable<ElementAnimation['params']>
type Size = { width: number; height: number }

/** what PowerPoint's effect plays as; what its Effect Options mean there */
interface Play {
  effect: AnimationEffect
  params?: (option: Record<string, string>) => Params
  /** it plays as PowerPoint does; any other is its nearest */
  exact?: (option: Record<string, string>) => boolean
}

const SHAPES: Record<string, string> = {
  circle: 'circle',
  box: 'rectangle',
  diamond: 'diamond',
  plus: 'cross',
}
const always = () => true
const axis: Play['params'] = ({ direction }) => ({ axis: direction! })

const PLAYS: Partial<Record<Kind, Play>> = {
  splitIn: {
    effect: 'barn-door',
    exact: always,
    params: ({ direction }) => ({
      axis: direction!.startsWith('horizontal') ? 'horizontal' : 'vertical',
      inward: direction!.endsWith('In'),
    }),
  },
  shapeIn: {
    effect: 'iris',
    // closing in plays as opening out
    exact: ({ direction }) => direction === 'out',
    params: ({ shapes }) => ({ shape: SHAPES[shapes!]!, x: 50, y: 50 }),
  },
  wheel: {
    effect: 'wheel',
    exact: always,
    params: ({ spokes }) => ({ spokes: Number(spokes) }),
  },
  shrinkTurn: { effect: 'shrink-turn', exact: always },
  blinds: { effect: 'blinds', params: axis },
  randomBars: { effect: 'blinds', params: axis },
  peekIn: { effect: 'wipe', params: ({ direction }) => ({ from: direction! }) },
  peekOut: { effect: 'wipe-out', params: ({ direction }) => ({ to: direction! }) },
  // named for the way its edge runs
  strips: {
    effect: 'diagonal-wipe',
    params: ({ direction }) => ({ from: direction!.startsWith('left') ? 'right' : 'left' }),
  },
}

/** the other presets by the effect nearest to them; one in no list fades or pulses */
const NEAREST: Partial<Record<AnimationEffect, Kind[]>> = {
  wheel: ['wedge'],
  'pixel-resolve': ['checkerboard', 'dissolveIn'],
  zoom: [
    ...(['zoom', 'fadedZoom', 'expand', 'centerRevolve', 'growTurn', 'spinner'] as const),
    ...(['stretch', 'compress', 'pinwheel', 'spiralIn'] as const),
  ],
  'card-flip': ['swivel', 'basicSwivel', 'flip'],
  rise: ['ascend', 'riseUp', 'curveUp'],
  drop: ['descend', 'drop'],
  'fly-left': ['boomerang', 'whip'],
  'fly-up': ['credits'],
  'glow-up': ['lighten'],
  grow: ['grow', 'growWithColor'],
  spin: ['spin'],
  wiggle: ['wave'],
  shake: ['shimmer'],
  'wipe-out': ['blindsOut', 'randomBarsOut', 'splitOut', 'stripsOut'],
  'zoom-out': [
    ...(['zoomOut', 'fadedZoomOut', 'shapeOut', 'wedgeOut', 'wheelOut'] as const),
    ...(['contract', 'collapse', 'stretchy'] as const),
  ],
  'shrink-turn': [
    ...(['swivelOut', 'basicSwivelOut', 'flipOut', 'centerRevolveOut'] as const),
    ...(['spinnerOut', 'pinwheelOut', 'spiralOut', 'floatAcrossOut'] as const),
  ],
  'fly-out-up': ['ascendOut', 'creditsOut'],
  'fly-out-down': ['descendOut', 'sinkDown', 'curveDown', 'bounceOut', 'dropOut'],
  'fly-out-right': ['boomerangOut', 'whipOut'],
}
for (const [effect, kinds] of Object.entries(NEAREST))
  for (const kind of kinds) PLAYS[kind] = { effect: effect as AnimationEffect }

const byClass = (kind: Kind): AnimationEffect => {
  const cls = animPresetOf(kind)?.cls
  if (cls === 'exit' || kind === 'fadeOut') return 'fade-out'
  return cls === 'emph' || kind === 'pulse' ? 'pulse' : 'fade'
}
const playOf = (kind: Kind): Play => PLAYS[kind] ?? { effect: byClass(kind) }

/** the effects the import has one of its own for, at PowerPoint's own options */
const OURS = new Set<Kind>([
  ...(['appear', 'fade', 'flyIn', 'zoom', 'wipe', 'wipeDown'] as const),
  ...(['pulse', 'spin', 'grow', 'teeter', 'shrink', 'motionPath'] as const),
  ...(['disappear', 'fadeOut', 'flyOut', 'wipeOut', 'zoomOut'] as const),
])

/** a preset the engine does not know is read as one of these, whose own ids these are */
const STAND_IN: Partial<Record<Kind, number>> = { fade: 10, pulse: 26, fadeOut: 10 }

const KEPT = new Set<Kind>([...ANIM_PRESET_KINDS, 'zoom', 'zoomOut'])
const keyOf = (kind: Kind, variant?: string) => {
  const def = animPresetOf(kind, variant)
  // Transparency's amount, which PowerPoint's ids do not say, stands for its subtype
  const sub = kind === 'transparency' && variant ? variant : def?.sub
  return def && `${def.cls}:${def.id}:${sub}`
}

/** the preset of a `pptxPreset` */
function presetOf(key: string): { kind: Kind; variant?: string } | undefined {
  const [cls, id] = key.split(':')
  const kind = ANIM_PRESET_KINDS.find((k) => keyOf(k) === key)
  return kind
    ? { kind }
    : (animVariantsById(cls!, Number(id)).find((v) => keyOf(v.kind as Kind, v.variant) === key) as
        { kind: Kind; variant: string } | undefined)
}

interface Played {
  effect: AnimationEffect
  /** those that are not the effect's own */
  params?: Params
  exact: boolean
  /** its `ElementAnimation.pptxPreset`: a save writes the preset itself again */
  key?: string
}

const same = (effect: string, params: Params | undefined, key: string, value: unknown) =>
  String(params?.[key] ?? effectOf(effect).params?.[key]) === String(value)

/** What a PowerPoint effect plays as; null for one with an effect of its own here. */
export function playedAs(a: SlideAnimation): Played | null {
  if (a.effect.startsWith('media')) return null
  const id = STAND_IN[a.effect]
  if (OURS.has(a.effect) && !a.variant) {
    if (!a.preset || !id || a.preset.id === id) return null
    return { effect: byClass(a.effect), exact: false }
  }
  const { effect, params, exact } = playOf(a.effect)
  const option = animOptionPicks(a.effect, a.variant)
  const own = Object.entries(params?.(option) ?? {}).filter(
    ([key, value]) => !same(effect, undefined, key, value),
  )
  const isExact = exact?.(option) ?? false
  const key = !isExact && KEPT.has(a.effect) ? keyOf(a.effect, a.variant) : undefined
  return {
    effect,
    exact: isExact,
    ...(own.length ? { params: Object.fromEntries(own) } : {}),
    ...(key ? { key } : {}),
  }
}

/** the preset ids an effect is written with, where its shape makes them several or it has no table entry */
const SHAPED = [6, 4, 8, 13]
const IDS: Partial<Record<Kind, number[]>> = { shapeIn: SHAPED, shapeOut: SHAPED, splitIn: [16] }
const variantsOf = (kind: Kind): string[] => {
  const def = animPresetOf(kind)
  return (IDS[kind] ?? (def ? [def.id] : []))
    .flatMap((id) => animVariantsById(def?.cls ?? 'entr', id))
    .flatMap((v) => (v.kind === kind ? v.variant : []))
}

/**
 * The options of `kind` that play as the animation's params: of those that play alike the `kept`
 * ones, then the ones it plays exactly as; null when none do
 */
function variantOf(
  kind: Kind,
  a: { effect: string } & Pick<ElementAnimation, 'params'>,
  kept?: { variant?: string },
): { variant?: string } | null {
  const { params, exact } = playOf(kind)
  const alike = [undefined, ...variantsOf(kind)]
    .map((variant) => ({ variant, option: animOptionPicks(kind, variant) }))
    .filter(({ option }) =>
      Object.entries(params?.(option) ?? {}).every(([k, value]) =>
        same(a.effect, a.params, k, value),
      ),
    )
  const hit =
    (kept && alike.find(({ variant }) => variant === kept.variant)) ??
    alike.find(({ option }) => exact?.(option)) ??
    alike[0]
  return hit ? { ...(hit.variant && { variant: hit.variant }) } : null
}

/** a motion path of PowerPoint (fractions of the slide) in page px */
export function pagePath(path: string, size: Size): string {
  let i = 0
  return path
    .replace(/\s*E\s*$/i, '')
    .replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) =>
      String(round(Number(n) * (i++ % 2 === 0 ? size.width : size.height))),
    )
}

export type Point = { x: number; y: number }

/** where a path (page px) ends */
export const pathEnd = (path: string): Point => pathPoints(path).at(-1)!

/** a path (page px) moved. PowerPoint counts each path from the shape's place on the slide, the page
 * from where the paths before left it. */
export const movedPath = (path: string, { x, y }: Point): string => shiftMotionPath(path, x, y)

/** where an effect of a build plays, beside its options */
const STEP = new Set(['paragraph', 'chartStep', 'series', 'category'])

/** whether `preset` can still say all of the animation: a setting it has no option for is as it
 * was read, and so is the length of one that only sets a look */
function stillSays(
  preset: { kind: Kind; variant?: string },
  a: { effect: string } & Partial<Pick<ElementAnimation, 'params' | 'duration'>>,
): boolean {
  const { effect, params } = playOf(preset.kind)
  if (effect !== a.effect) return false
  if (a.duration && animPresetOf(preset.kind, preset.variant)?.dur === 0) return false
  const options = params?.(animOptionPicks(preset.kind, preset.variant)) ?? {}
  const own = effectOf(effect).params ?? {}
  return Object.keys(a.params ?? {}).every(
    (key) => STEP.has(key) || key in options || same(effect, a.params, key, own[key]),
  )
}

type Written = Pick<
  SlideAnimation,
  'effect' | 'direction' | 'variant' | 'motionPath' | 'pathPreset'
> & { lossy?: true }

/** the preset an animation still is, with the options its params now name */
export function keptPreset(
  a: Parameters<typeof stillSays>[1] & Pick<ElementAnimation, 'pptxPreset'>,
): { effect: Kind; variant?: string } | undefined {
  const key = a.pptxPreset?.split('#')[0]
  const kept = key && presetOf(key)
  const variant = kept && stillSays(kept, a) && variantOf(kept.kind, a, kept)
  return variant ? { effect: kept.kind, ...variant } : undefined
}

/**
 * An animation as PowerPoint's effect: the preset it came from while it still plays as that,
 * else its effect's own (the effect registry's mapping); null when PowerPoint has none.
 */
export function writtenAs(a: ElementAnimation, size: Size): Written | null {
  const path = /^path:(\d+):/.exec(a.pptxPreset ?? '')
  const preset = path && motionPathPresetOf(Number(path[1]))
  if (preset && a.effect === 'path' && a.path === pagePath(preset.path, size))
    return { effect: 'motionPath', motionPath: preset.path, pathPreset: preset.id }
  const kept = keptPreset(a)
  if (kept) return kept
  const own = effectOf(a.effect).pptx
  if (!own) return null
  const kind = own.effect as Kind
  const variant = PLAYS[kind]?.effect === a.effect ? variantOf(kind, a) : {}
  return {
    effect: kind,
    ...(own.direction ? { direction: own.direction } : {}),
    ...variant,
    ...(own.lossy || !variant ? { lossy: true } : {}),
  }
}
