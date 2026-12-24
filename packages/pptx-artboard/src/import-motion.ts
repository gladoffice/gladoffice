// SPDX-License-Identifier: Apache-2.0
// PPTX import: animations and slide transitions (import.ts).
import type {
  TransitionEffect,
  CanvasElement,
  AnimationEffect,
  ElementAnimation,
  Page,
} from '@gladoffice/artboard/model'
import {
  getSlideAnimations,
  isMediaEffect,
  getSlideTransition,
  type OpenedPptx,
  type Slide,
  type SlideAnimation,
} from '@gladoffice/pptx-engine'
import { NATIVE_TRANSITIONS } from './transitions'
import {
  SPLIT_DEFAULT,
  presetKey,
  presetOf,
  splitParams,
  subtyped,
  type PresetClass,
} from './anim-presets'
import { normalizedTimingXml } from './media-timing'
import { readEffectSounds } from './sounds'
import { type SlideContext, note, round } from './import-context'

const DIRECTIONS: Record<string, AnimationEffect> = {
  left: 'fly-left',
  right: 'fly-right',
  top: 'fly-down',
  bottom: 'fly-up',
}

/** PowerPoint's motion path (fractions of the slide) in page px */
function pagePath(path: string, ctx: SlideContext): string {
  let i = 0
  return path
    .replace(/\s*E\s*$/i, '')
    .replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) =>
      String(round(Number(n) * (i++ % 2 === 0 ? ctx.size.width : ctx.size.height))),
    )
}

const FLY_OUT: Record<string, AnimationEffect> = {
  left: 'fly-out-left',
  right: 'fly-out-right',
  top: 'fly-out-up',
  bottom: 'fly-out-down',
}

/**
 * The parameters an imported effect keeps (docs/spec/motion.md, 2.1): a wipe's side as
 * `from`, a wipe out's as `to`.
 */
function animationParams(a: SlideAnimation): ElementAnimation['params'] {
  // no side is PowerPoint's default, the bottom (the artboard effects' own is the left)
  if (a.effect === 'wipe') return { from: a.direction ?? 'bottom' }
  if (a.effect === 'wipeDown') return { from: 'top' }
  if (a.effect === 'wipeOut' && a.direction !== 'left') return { to: a.direction ?? 'bottom' }
  // the engine reports Split's subtype only where it is not its own default
  if (a.effect === 'splitIn') return splitParams(a.preset?.sub ?? SPLIT_DEFAULT)
  return undefined
}

/** a preset the engine keeps verbatim, as the preset table lists it */
const listedPreset = (a: SlideAnimation) => {
  const preset =
    a.presetXml && a.preset && !isMediaEffect(a.effect) && presetOf(a.preset.cls, a.preset.id)
  return preset ? subtyped(preset, a.preset!.sub) : undefined
}

/**
 * Entrances the engine plays itself but GladOffice only approximates: their preset is kept
 * like a listed one's, with the subtype the engine read or its own default
 */
const ENGINE_APPROX: Partial<Record<SlideAnimation['effect'], [PresetClass, number]>> = {
  bounce: ['entr', 26],
  flipIn: ['entr', 30],
  // the engine's Shrink & Turn is LibreOffice's Float Out (anim-presets.ts)
  shrink: ['exit', 30],
}

function animationEffect(a: SlideAnimation, ctx: SlideContext): AnimationEffect | null {
  const listed = listedPreset(a)
  if (listed) {
    if (!listed.exact) note(ctx, 'animation.effect', 'approx')
    return listed.effect
  }
  // any other preset the engine keeps verbatim plays as the nearest effect of its class
  if (a.presetXml && !isMediaEffect(a.effect)) note(ctx, 'animation.effect', 'approx')
  switch (a.effect) {
    case 'fade':
    case 'appear':
      return 'fade'
    case 'flyIn':
      return DIRECTIONS[a.direction ?? 'bottom'] ?? 'fly-up'
    case 'zoom':
      return 'zoom'
    case 'mediaPlay':
    case 'mediaPause':
    case 'mediaStop':
      // a command to a clip that imported as media; anything else has nothing to play
      if (ctx.bySpid.get(a.spid)?.type === 'media' && !a.presetXml)
        return a.effect === 'mediaPlay' ? 'play' : a.effect === 'mediaPause' ? 'pause' : 'stop'
      note(ctx, 'animation.effect', 'lost')
      return null
    case 'wipe':
    case 'wipeDown':
      return 'wipe'
    case 'splitIn':
      return 'barn-door'
    case 'bounce':
    case 'flipIn':
      note(ctx, 'animation.effect', 'approx')
      return 'fade'
    case 'pulse':
    case 'spin':
    case 'grow':
    case 'teeter':
    case 'disappear':
      return a.effect
    case 'fadeOut':
      return 'fade-out'
    case 'flyOut':
      return FLY_OUT[a.direction ?? 'bottom'] ?? 'fly-out-down'
    case 'wipeOut':
      return 'wipe-out'
    case 'zoomOut':
      return 'zoom-out'
    case 'shrink':
      return 'shrink-turn'
    case 'motionPath':
      return 'path'
    default:
      // any other effect is listed as lost
      note(ctx, 'animation.effect', 'lost')
      return null
  }
}

/**
 * Effects a click on an object starts are not imported (docs/spec/pptx-mapping.md, Animations,
 * Triggers): the report lists them, but not the click on a clip that plays the clip itself.
 */
function noteTriggers(bodySuffix: string, ctx: SlideContext) {
  for (const [sequence] of bodySuffix.matchAll(/<p:seq\b(?:(?!<\/p:seq>).)*/gs)) {
    if (!sequence.includes('nodeType="interactiveSeq"')) continue
    const targets = new Set(
      [...sequence.matchAll(/<p:spTgt\b[^>]*\bspid="(\d+)"/g)].map((m) => m[1]),
    )
    for (const [, kind] of sequence.matchAll(/<p:cTn\b[^>]*\bpresetClass="(\w+)"/g))
      if (kind !== 'mediacall' || targets.size > 1) note(ctx, 'animation.trigger', 'lost')
  }
}

/**
 * The main sequence as artboard entrance animations: each click starts a step; a
 * step's delay counts from the start of the step before it in the same group.
 */
export function importAnimations(slide: Slide, ctx: SlideContext, opened: OpenedPptx) {
  let order = 0
  let prev: { start: number; end: number } | null = null
  const readable = { ...slide, bodySuffix: normalizedTimingXml(slide.bodySuffix) }
  noteTriggers(readable.bodySuffix, ctx)
  // each effect's sound, in the engine's reading order (docs/spec/sound-effects.md)
  const sounds = readEffectSounds(opened, slide, readable.bodySuffix)
  let at = -1
  /** each text box's open By Paragraph build: its paragraph effects so far */
  const builds = new Map<CanvasElement, ElementAnimation>()
  /** each chart's build by category (export's chartBuild): its chart-grow and its steps so far */
  const grows = new Map<CanvasElement, { grow: ElementAnimation; part: number; stagger: number }>()
  for (const a of getSlideAnimations(readable)) {
    at += 1
    const el = ctx.bySpid.get(a.spid)
    if (a.trigger === 'onClick') {
      order += 1
      prev = null
    }
    const duration =
      a.effect === 'appear' || a.effect === 'disappear'
        ? 1
        : isMediaEffect(a.effect)
          ? 0
          : a.durationMs
    // the engine's delays count from the step before: its start (withPrev) or end (afterPrev)
    const start: number = !prev
      ? a.delayMs
      : a.trigger === 'afterPrev'
        ? prev.end + a.delayMs
        : prev.start + a.delayMs
    // a chart build by category is one chart-grow: its categories are part of it
    const grow = el?.type === 'chart' && a.chart?.step === 'category' ? grows.get(el) : undefined
    if (grow) {
      if (grow.part === 1) grow.stagger = a.delayMs
      grow.part += 1
      // its own duration: the categories' run plus the stagger between them (chartBuild)
      const span = grow.stagger * (grow.part - 1)
      grow.grow.duration = duration > span ? duration + span : 2 * duration
      if (grow.stagger !== 60) grow.grow.params = { stagger: grow.stagger }
      else delete grow.grow.params
      prev = { start, end: start + duration }
      continue
    }
    const charted = el?.type === 'chart' && a.chart?.step === 'gridLegend'
    const effect = charted ? 'chart-grow' : el ? animationEffect(a, ctx) : null
    if (!el) note(ctx, 'animation.target', 'lost')
    // a later paragraph of a By Paragraph build is part of the effect its first one made
    const build = el && a.paragraph != null ? builds.get(el) : undefined
    if (el && effect && build && build.effect === effect && a.trigger !== 'withPrev') {
      build.byParagraph = true
      prev = { start, end: start + duration }
      continue
    }
    if (el && a.paragraph != null && el.type !== 'text') note(ctx, 'animation.effect', 'approx')
    if (el && effect) {
      const animation: ElementAnimation = {
        effect,
        duration,
        delay: Math.max(0, start - (prev?.start ?? 0)),
        trigger: order === 0 ? 'auto' : 'click',
        order,
      }
      const listed = charted ? undefined : listedPreset(a)
      const params = charted ? undefined : listed ? listed.params : animationParams(a)
      if (params) animation.params = { ...params }
      // the preset is written back while the effect stays (Animation presets)
      if (a.preset && (listed || (a.preset.cls === 'path' && effect === 'path')))
        animation.pptxPreset = presetKey(a.preset.cls, a.preset.id, a.preset.sub)
      const approx = ENGINE_APPROX[a.effect]
      if (approx && !a.presetXml)
        animation.pptxPreset = presetKey(approx[0], approx[1], a.preset?.sub ?? 0)
      const sound = sounds[at]
      if (sound !== undefined) animation.sound = sound
      if (charted) grows.set(el, { grow: animation, part: 0, stagger: 60 })
      // a motion path in page px (PowerPoint's is in fractions of the slide)
      if (effect === 'path') animation.path = pagePath(a.motionPath ?? 'M 0 0 L 0.25 0', ctx)
      // a second effect on the same shape is one more of its effects (Add Animation)
      if (el.animation) el.animations = [...(el.animations ?? []), animation]
      else el.animation = animation
      if (a.paragraph != null && el.type === 'text') builds.set(el, animation)
      else builds.delete(el)
    }
    prev = { start, end: start + duration }
  }
}

// ── layouts and placeholders ────────────────────────────────────────────

const SPEED: Record<string, number> = { fast: 500, med: 750, slow: 1000 }

export function transition(slide: Slide): Page['transition'] | undefined {
  const kind = getSlideTransition(slide)
  // PowerPoint 2010 and 2013 transitions GladOffice plays (docs/spec/motion.md, 2.11)
  const native = Object.keys(NATIVE_TRANSITIONS).find((id) =>
    NATIVE_TRANSITIONS[id]!.read.test(slide.bodySuffix),
  ) as TransitionEffect | undefined
  if (kind === 'none' && !native) return undefined
  // PowerPoint's Uncover is its pull transition
  const effect: TransitionEffect =
    native ?? (kind === 'pull' ? 'uncover' : (kind as TransitionEffect))
  const dur = /<p:transition\b[^>]*\bp14:dur="(\d+)"/.exec(slide.bodySuffix)?.[1]
  const spd = /<p:transition\b[^>]*\bspd="(\w+)"/.exec(slide.bodySuffix)?.[1]
  const params = native ? undefined : transitionParams(effect, slide.bodySuffix)
  return {
    effect,
    duration: dur ? Number(dur) : (SPEED[spd ?? ''] ?? 750),
    ...(params ? { params } : {}),
  }
}

/** the side each PowerPoint move comes from, and each sided transition's own side */
const FROM: Record<string, string> = { r: 'left', l: 'right', d: 'top', u: 'bottom' }

const OWN_SIDE: Record<string, string> = {
  wipe: 'left',
  push: 'right',
  cover: 'right',
  uncover: 'right',
}

/** a transition's effect options as params: a side other than its own, a fade through black */
function transitionParams(effect: string, xml: string): Record<string, string> | undefined {
  if (effect === 'fade')
    return /<p:fade\b[^>]*\bthruBlk="(?:1|true)"/.test(xml) ? { through: 'black' } : undefined
  const own = OWN_SIDE[effect]
  if (!own) return undefined
  const dir = /<p:(?:wipe|push|cover|pull)\b[^>]*\bdir="(\w+)"/.exec(xml)?.[1]
  const from = dir ? FROM[dir] : undefined
  return from && from !== own ? { from } : undefined
}
