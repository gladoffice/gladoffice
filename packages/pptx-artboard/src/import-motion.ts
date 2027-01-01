// SPDX-License-Identifier: Apache-2.0
// PPTX import: animations and slide transitions (import.ts).
import { paintable } from '@gladoffice/artboard/animation/effects/keyframes-colour'
import { partsRun } from '@gladoffice/artboard/animation/chart-parts'
import { playsPreset } from '@gladoffice/artboard/animation/preset-player'
import { paragraphBuild } from '@gladoffice/artboard/model'
import type {
  TransitionEffect,
  CanvasElement,
  AnimationEffect,
  ElementAnimation,
  Page,
} from '@gladoffice/artboard/model'
import {
  getSlideAnimations,
  type OpenedPptx,
  type Slide,
  type SlideAnimation,
  isMediaEffect,
} from '@gladoffice/pptx-engine'
import { presetProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import { NATIVE_TRANSITIONS, plainTransition } from './transitions'
import { normalizedTimingXml } from './media-timing'
import { effectStarts, readEffectSounds } from './sounds'
import { type SlideContext, note } from './import-context'
import { movedPath, pagePath, pathEnd, playedAs, type Point } from './anim-presets'
import { tinting } from './preset-colours'
import { inLine, isShapeText, letterWait, styling, textWait } from './preset-letters'
import { uncovers } from './preset-masks'
import { remember } from './file-effects'
import { asMain, presets, repeats, triggerSequences } from './triggers'

const DIRECTIONS: Record<string, AnimationEffect> = {
  left: 'fly-left',
  right: 'fly-right',
  top: 'fly-down',
  bottom: 'fly-up',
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
  return undefined
}

/** whether the show's player does to an element all that a preset it has does in PowerPoint */
function playsWhole(
  el: CanvasElement,
  { effect, variant, paragraph }: SlideAnimation,
  { theme }: SlideContext,
): boolean {
  if (paragraph != null) return false
  const program = presetProgram(effect, variant)!
  const [, inside] = el.type === 'group' && isShapeText(el.children) ? el.children : []
  if (el.type === 'group' && (!inside || inLine(program))) return false
  const text = inside ?? el
  if (text.type === 'text') {
    // letters that start together but each from its own place: here the text moves from its own
    if (text.warp || (program.build && letterWait(program, '', 0) === undefined)) return false
  } else if (styling(program) && !tinting(program).length) return false
  if (uncovers(program) && !(el.width && el.height)) return false
  const colours = tinting(program)
  if (!colours.length) return true
  if (!theme && colours.some((b) => b.type !== 'colorBy')) return false
  const targets = new Set(colours.map((b) => b.target))
  const paint = paintable(el)
  if (el.type === 'text') return !!paint?.fill && targets.has('text')
  return !!(targets.has('fill') ? paint?.fill : targets.has('stroke') && paint?.stroke)
}

/** ms the letters of an effect's text wait for one another where the page plays them so */
function waitOf(el: CanvasElement | undefined, a: SlideAnimation): number {
  if (a.presetXml || !el) return 0
  const key = playedAs(a)?.key
  const program = presetProgram(a.effect, a.variant)
  if (!key || !program) return 0
  return textWait(el, program, letterWait(program, key, a.durationMs), a.paragraph)
}

function animationEffect(a: SlideAnimation, ctx: SlideContext): AnimationEffect | null {
  const played = playedAs(a)
  if (played) {
    const el = ctx.bySpid.get(a.spid)
    // a preset the show's player has plays as in PowerPoint
    const own = !a.presetXml && playsPreset({ effect: played.effect, pptxPreset: played.key })
    if (!played.exact && !(own && el && playsWhole(el, a, ctx)))
      note(ctx, 'animation.effect', 'approx')
    return played.effect
  }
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
      return null
  }
}

/**
 * The slide's effects: the main sequence, then the ones a click on an object starts
 * (docs/spec/pptx-mapping.md, Animations, Triggers). A sequence comes in whole or not at all:
 * a save writes those that did (the ids returned), and keeps the others as they are.
 */
export function importAnimations(slide: Slide, ctx: SlideContext, opened: OpenedPptx): number[] {
  const readable = { ...slide, bodySuffix: normalizedTimingXml(slide.bodySuffix) }
  let order = importSequence(readable, ctx, opened, 0)
  const sequences = triggerSequences(readable.bodySuffix).filter((s) => !s.own)
  const readableEffects = (s: (typeof sequences)[number]) => {
    const effects = getSlideAnimations(asMain(slide, s))
    const quiet = { ...ctx, report: new Map() }
    return (
      effects.length === presets(s.xml).length &&
      !repeats(s.xml) &&
      effects.every((a) => ctx.bySpid.has(a.spid) && animationEffect(a, quiet))
    )
  }
  return sequences.flatMap((s) => {
    const on = s.spid !== null && readableEffects(s) ? ctx.bySpid.get(s.spid) : undefined
    if (on) order = importSequence(asMain(slide, s), ctx, opened, order, on.id)
    else presets(s.xml).forEach(() => note(ctx, 'animation.trigger', 'lost'))
    return on ? s.id : []
  })
}

/**
 * One sequence as artboard animations: each click starts a step; a step's delay counts from
 * the start of the step before it in the same group. `order`: the last one taken; returns
 * the last one it took. `clickOn`: the element whose click starts the sequence.
 */
function importSequence(
  readable: Slide,
  ctx: SlideContext,
  opened: OpenedPptx,
  order: number,
  clickOn?: string,
): number {
  // each effect's sound, in the engine's reading order (docs/spec/sound-effects.md)
  const sounds = readEffectSounds(opened, readable)
  let at = -1
  const items = getSlideAnimations(readable)
  const starts = effectStarts(readable.bodySuffix)
  let through = -1
  /** each chart's build by category (export's chartBuild): its chart-grow and its steps so far */
  const grows = new Map<
    CanvasElement,
    { grow: ElementAnimation; of: ReadEffect; part: number; stagger: number }
  >()
  const read: ReadEffect[] = []
  /** where the paths so far left each shape: the page counts the next one from there */
  const left = new Map<number, Point>()
  /** the clips the last command paused, which another Pause lets go on */
  const paused = new Set<number>()
  for (const a of items) {
    at += 1
    if (a.triggerSpid != null) continue
    const el = ctx.bySpid.get(a.spid)
    // the click on its object starts a sequence's first effect, whatever its own start says
    if (a.trigger === 'onClick' || (at === 0 && clickOn !== undefined)) {
      order += 1
    }
    const duration =
      a.effect === 'appear' || a.effect === 'disappear'
        ? 1
        : isMediaEffect(a.effect)
          ? 0
          : a.durationMs
    const start = starts[at]!
    // a chart build by category is one chart-grow: its categories are part of it
    const grow = el?.type === 'chart' && a.chart?.step === 'category' ? grows.get(el) : undefined
    if (grow) {
      if (grow.part === 1) grow.stagger = start - grow.of.start
      grow.part += 1
      // its own duration: the categories' run plus the stagger between them (chartBuild)
      const span = grow.stagger * (grow.part - 1)
      grow.grow.duration = duration > span ? duration + span : 2 * duration
      if (grow.stagger !== 60) grow.grow.params = { stagger: grow.stagger }
      else delete grow.grow.params
      grow.of.last = grow.of.start + partsRun(el!, grow.grow)
      continue
    }
    const next = items[at + 1]
    const charted =
      el?.type === 'chart' &&
      a.chart?.step === 'gridLegend' &&
      next?.spid === a.spid &&
      next.chart?.step === 'category'
    let effect = charted ? 'chart-grow' : el ? animationEffect(a, ctx) : null
    if (effect === 'pause' && paused.delete(a.spid)) effect = 'play'
    else if (effect === 'pause') paused.add(a.spid)
    else if (isMediaEffect(a.effect)) paused.delete(a.spid)
    if (!el) note(ctx, 'animation.target', 'lost')
    if (at <= through) {
      // a click of its own shows each later paragraph, unless they come by themselves
      if (order === 0) read.at(-1)!.last = start
      continue
    }
    if (el && a.paragraph != null && el.type !== 'text') note(ctx, 'animation.effect', 'approx')
    if (el && effect) {
      const animation: ElementAnimation = {
        effect,
        duration,
        delay: 0,
        trigger: order === 0 ? 'auto' : 'click',
        order,
        ...(clickOn !== undefined && { clickOn }),
      }
      const played = charted ? null : playedAs(a)
      const params = charted ? undefined : played ? played.params : animationParams(a)
      if (params) animation.params = params
      const sound = sounds[at]
      if (sound !== undefined) animation.sound = sound
      const of = { el, animation, start, last: start }
      read.push(of)
      if (charted) grows.set(el, { grow: animation, of, part: 0, stagger: 60 })
      // a motion path in page px (PowerPoint's is in fractions of the slide)
      if (effect === 'path') {
        const path = pagePath(a.motionPath ?? 'M 0 0 L 0.25 0', ctx.size)
        const from = clickOn === undefined ? left.get(a.spid) : undefined
        animation.path = from ? movedPath(path, { x: -from.x, y: -from.y }) : path
        left.set(a.spid, pathEnd(path))
      }
      // the preset is written back while the effect stays (Animation presets)
      if (played?.key) animation.pptxPreset = played.key
      if (a.pathPreset) animation.pptxPreset = `path:${a.pathPreset}:0`
      if (ctx.effects && !charted) remember(ctx.effects, a, animation)
      // a second effect on the same shape is one more of its effects (Add Animation)
      if (el.animation) el.animations = [...(el.animations ?? []), animation]
      else el.animation = animation
      if (a.paragraph != null && el.type === 'text') {
        const lines = paragraphBuild(el, { ...animation, byParagraph: true })
        const later = order === 0 ? 'afterPrev' : 'onClick'
        if (
          lines.length &&
          lines.every((line, i) => {
            const part = items[at + i]
            // each waits for the letters of the one before (export-timing.ts)
            const wait = i ? waitOf(el, { ...a, paragraph: lines[i - 1] }) : 0
            return (
              part?.spid === a.spid &&
              part.paragraph === line &&
              part.effect === a.effect &&
              part.variant === a.variant &&
              part.direction === a.direction &&
              part.durationMs === a.durationMs &&
              repeats(part.presetXml ?? '') === repeats(a.presetXml ?? '') &&
              (!i ||
                (part.trigger === later &&
                  (!part.delayMs || Math.abs(part.delayMs - wait) <= 1) &&
                  !sounds[at + i]))
            )
          })
        ) {
          animation.byParagraph = true
          through = at + lines.length - 1
        } else animation.params = { ...params, paragraph: a.paragraph }
      }
      if (a.chart && !charted)
        animation.params = {
          ...params,
          chartStep: a.chart.step,
          ...(a.chart.series !== undefined
            ? { series: a.chart.series, category: a.chart.category! }
            : {}),
        }
    }
  }
  setDelays(read, [...ctx.bySpid.values()])
  return order
}

/** an effect as read: when it starts in its click, and when the last of its parts does */
interface ReadEffect {
  el: CanvasElement
  animation: ElementAnimation
  start: number
  last: number
}

/**
 * Delays that start each effect when the file does. Effects of one order play as their objects
 * are painted, each delay from the one before. The automatic ones the file plays otherwise get
 * orders of their own (a narration's sound lies on top, one object's effects are listed out of
 * turn); those of one click share its order, so
 * one that starts before the one painted under it has a negative delay.
 */
function setDelays(read: readonly ReadEffect[], painted: readonly CanvasElement[]): void {
  const places = new Map(painted.map((el, place) => [el, place]))
  const place = ({ el }: ReadEffect) => places.get(el)!
  const groups = new Map<number, ReadEffect[]>()
  for (const e of read) groups.set(e.animation.order, [...(groups.get(e.animation.order) ?? []), e])
  for (const [order, group] of groups) {
    if (order > 0) group.sort((a, b) => place(a) - place(b))
    else {
      const listed = new Map(group.map((e, k) => [e, k]))
      const before = (a: ReadEffect, b: ReadEffect) =>
        place(a) - place(b) || listed.get(a)! - listed.get(b)!
      group.sort((a, b) => a.start - b.start)
      if (group.some((e, k) => k > 0 && before(e, group[k - 1]!) < 0))
        group.forEach(({ animation }, k) => (animation.order = k + 1 - group.length))
    }
    let from = 0
    for (const { animation, start, last } of group) {
      animation.delay = start - from
      from = last
    }
  }
}

// ── layouts and placeholders ────────────────────────────────────────────

const SPEED: Record<string, number> = { fast: 500, med: 750, slow: 1000 }

export function transition(slide: Slide): Page['transition'] | undefined {
  const kind = plainTransition(slide)
  // PowerPoint 2010 and 2013 transitions GladOffice plays (docs/spec/motion.md, 2.11)
  const native = Object.keys(NATIVE_TRANSITIONS).find((id) =>
    NATIVE_TRANSITIONS[id]!.read.test(slide.bodySuffix),
  ) as TransitionEffect | undefined
  if (!kind && !native) return undefined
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
