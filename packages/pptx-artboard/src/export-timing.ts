// SPDX-License-Identifier: Apache-2.0
// PPTX export: animations, the timing tree and slide transitions (export.ts).
import {
  buildTimeline,
  clicksOnly,
  slamSide,
  effectsOf,
  toChain,
  TRANSITIONS,
  paragraphBuild,
  type CanvasElement,
  type EffectSound,
  type ElementAnimation,
  type Page,
} from '@gladoffice/artboard/model'
import { effectOf } from '@gladoffice/artboard/animation/effects/index'
import {
  cleanupSupersededSlideResources,
  elementSpid,
  patchSlideXml,
  patchSlideTimingXml,
  setSlideAnimations,
  setSlideTransitionOptions,
  setSlideTransitionSound,
  type OpenedPptx,
  type SlideAnimation,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { presetProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import { NATIVE_TRANSITIONS, P14, P15, setPlainTransition } from './transitions'
import {
  normalizedTimingXml,
  patchMediaTimingXml,
  playPastClicks,
  readMediaTiming,
} from './media-timing'
import { keptPreset, movedPath, pathEnd, writtenAs, type Point } from './anim-presets'
import { letterWait, textWait } from './preset-letters'
import { fileEffect, type FileEffects } from './file-effects'
import { splitTriggers, withoutTriggers } from './triggers'
import { writeEffectSounds, writeTransitionSound } from './sounds'
import { EMU_PER_PX } from './units'
import { partsRun } from '@gladoffice/artboard/animation/chart-parts'
import type { ExportNotice } from './export-paint'

/** a zoom's picture is named as PowerPoint names its zooms, which is how it comes back */
export const zoomName = (el: CanvasElement, n: number) =>
  el.type === 'image' && el.zoom
    ? `${el.zoom.kind === 'section' ? 'Section' : 'Slide'} Zoom ${n + 1}`
    : el.type === 'image' && el.equation !== undefined
      ? `Equation ${n + 1}`
      : undefined

const MEDIA_COMMANDS = new Set(['play', 'pause', 'stop'])

/** ms the letters of each paragraph wait for one another in the preset written for it */
function waitsOf(el: CanvasElement, a: ElementAnimation, paragraphs: number[]): number[] {
  const kept = keptPreset(a)
  const program = kept && presetProgram(kept.effect, kept.variant)
  if (!program) return []
  const wait = letterWait(program, a.pptxPreset ?? '', a.duration)
  return paragraphs.map((p) => textWait(el, program, wait, p))
}

/** an animated element as the timing writer takes it (a clip says what it is) */
type Animated = {
  spid: number
  /** the element's id */
  of?: string
  animation: ElementAnimation
  media?: 'video' | 'audio'
  /** a By Paragraph build: the paragraphs it plays, in order */
  paragraphs?: number[]
  /** ms the letters of each of them wait for one another (pptx-mapping.md, Letters) */
  waits?: number[]
  /** a chart: its type and number of categories (chart builds, docs/spec/motion.md, 9.7) */
  chart?: { type: string; categories: number }
  /** a text's exit by line, word or letter, which PowerPoint gets as the whole text's */
  segments?: true
  /** how long after a chart that grows its last part starts, on the page and in the file */
  runs?: { page: number; file: number }
  /** its box on the slide (a block slams from its nearest edge) */
  box?: { x: number; y: number; width: number; height: number }
}

const splitExit = (el: CanvasElement, { effect, params }: ElementAnimation) =>
  el.type === 'text' &&
  !el.warp &&
  effectOf(effect).kind === 'exit' &&
  ['line', 'word', 'grapheme'].includes(String(params?.split))

const staggerOf = ({ params }: ElementAnimation) => Number(params?.stagger ?? 60) || 0

export const animatedOf = (spid: number, el: CanvasElement): Animated[] =>
  effectsOf(el).map((animation) => {
    const paragraphs = paragraphBuild(el, animation)
    return {
      spid,
      of: el.id,
      animation,
      waits: waitsOf(el, animation, paragraphs),
      box: { x: el.x, y: el.y, width: el.width, height: el.height },
      ...(el.type === 'media' ? { media: el.kind } : {}),
      ...(paragraphs.length ? { paragraphs } : {}),
      ...(splitExit(el, animation) ? { segments: true } : {}),
      ...(el.type === 'chart'
        ? { chart: { type: el.chart.type, categories: el.chart.categories.length } }
        : {}),
      ...(el.type === 'chart' && animation.effect === 'chart-grow'
        ? {
            runs: {
              page: partsRun(el, animation),
              file: staggerOf(animation) * Math.max(0, el.chart.categories.length - 1),
            },
          }
        : {}),
    }
  })

/**
 * Chart grow as PowerPoint's chart build by category (docs/spec/motion.md, 9.7): the
 * background (axes, gridlines, legend), then each category 60 ms after the one before;
 * columns wipe up, bars and lines from the left, pie wedges fade in.
 */
function chartBuild(
  first: SlideAnimation,
  chart: { type: string; categories: number },
  stagger = 60,
): SlideAnimation[] {
  const pie = chart.type === 'pie' || chart.type === 'doughnut'
  const look: Pick<SlideAnimation, 'effect' | 'direction'> = pie
    ? { effect: 'fade' }
    : {
        effect: 'wipe',
        direction: chart.type === 'column' || chart.type === 'area' ? 'bottom' : 'left',
      }
  const n = chart.categories
  const duration = Math.max(Math.round(first.durationMs / 2), first.durationMs - stagger * (n - 1))
  const { direction: _side, ...base } = first
  return [
    { ...base, ...look, durationMs: duration, chart: { step: 'gridLegend' } },
    ...Array.from({ length: n }, (_, i): SlideAnimation => ({
      ...base,
      ...look,
      trigger: 'withPrev',
      delayMs: i ? stagger : 0,
      durationMs: duration,
      chart: { step: 'category', index: i },
    })),
  ]
}

/**
 * The page camera as PowerPoint motion paths (docs/spec/motion.md, 5.4): each element off
 * the page plane travels its layer's path, starting with the slide, when the slide has
 * three depth layers or fewer. An element touching the slide's edge stays (PowerPoint
 * cannot keep its edge out of view); what is left out is in the notice.
 */
export function cameraAnimated(
  page: Page,
  ctx: { width: number; height: number; seed: string },
  targets: { spid: number; top: string }[],
  note: (effect: string) => void,
): Animated[] {
  const move = page.camera?.move
  // the slide's own camera only (a parallax push is its transition); push in and pull out
  // are left out (docs/spec/motion.md, 5.4)
  const camera = (buildTimeline(page, ctx).camera ?? []).filter((s) => s.effect === move)
  if (!move || !camera.length) return []
  if (move === 'push-in' || move === 'pull-out') {
    note(move)
    return []
  }
  const box = new Map(page.elements.map((el) => [el.id, el]))
  const edge = (id: string) => {
    const el = box.get(id)
    return (
      !el ||
      el.x <= 1 ||
      el.y <= 1 ||
      el.x + el.width >= ctx.width - 1 ||
      el.y + el.height >= ctx.height - 1
    )
  }
  const moving = camera.filter((s) => !edge(s.id))
  const end = (s: (typeof camera)[number]) => s.kf?.at(-1) ?? { x: 0, y: 0 }
  const layers = new Set(moving.map((s) => `${end(s).x ?? 0} ${end(s).y ?? 0}`))
  if (layers.size > 3) {
    note(move)
    return []
  }
  if (moving.length < camera.length) note(move)
  return moving.flatMap((s) => {
    const { x = 0, y = 0 } = end(s)
    const animation: ElementAnimation = {
      effect: 'path',
      path: `M0 0 L${x} ${y}`,
      duration: s.duration,
      delay: 0,
      trigger: 'auto',
      // with the slide, before its own entrances
      order: Number.MIN_SAFE_INTEGER,
    }
    return targets.filter((t) => t.top === s.id).map((t) => ({ spid: t.spid, animation }))
  })
}

/** a path in page px as PowerPoint's: fractions of the slide (x over its width, y its height) */
function slidePath(path: string, width: number, height: number): string {
  let i = 0
  return path.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (n) => {
    const v = Number(n) / (i++ % 2 === 0 ? width : height)
    return String(Math.round(v * 1e5) / 1e5)
  })
}

/**
 * The steps with their delays. A step of a click may start before the one listed before it
 * (a negative delay, slide-clicks.ts), which PowerPoint's chain cannot say: such a click's
 * steps are put in the order of their starts. A delay counts from the last part of a chart, and
 * the page and the file have not the same parts. The automatic steps are one chain, whatever
 * their orders.
 */
function byStart<T extends Pick<Animated, 'animation' | 'runs'> & { on?: number }>(
  steps: readonly T[],
): (T & { delay: number })[] {
  const groups: T[][] = []
  for (const s of steps) {
    const last = groups.at(-1)?.[0]
    const same =
      last &&
      s.animation.trigger === last.animation.trigger &&
      (s.animation.trigger === 'auto' ||
        (last.on === s.on && last.animation.order === s.animation.order))
    if (same) groups.at(-1)!.push(s)
    else groups.push([s])
  }
  return groups.flatMap((group) => {
    if (!group.some((s) => s.animation.delay < 0 || s.runs))
      return group.map((s) => ({ ...s, delay: s.animation.delay }))
    let at = 0
    let before: ElementAnimation | null = null
    const placed = group.map((s) => {
      // a group's one step comes again for each of its children, at the same start
      if (s.animation !== before) at += s.animation.delay
      before = s.animation
      const start = at
      at += s.runs?.page ?? 0
      return { s, at: start, last: start + (s.runs?.file ?? 0) }
    })
    placed.sort((a, b) => a.at - b.at)
    return placed.map(({ s, at }, i) => ({ ...s, delay: at - (placed[i - 1]?.last ?? 0) }))
  })
}

/**
 * The page's timeline as PowerPoint's main sequence. Artboard delays count from the
 * start of the step before in the same group, as the engine's `withPrev` delays do (it
 * writes PowerPoint's starts from the click, or the slide, itself). The effects a click on
 * an object starts come last, object by object (`triggers`, with their click groups).
 */
function timing(
  animated: Animated[],
  note: (effect: string) => void,
  size: { width: number; height: number },
  spidOf: SpidOf,
  effects: FileEffects | undefined,
): {
  anims: SlideAnimation[]
  sounds: (EffectSound | undefined)[]
  triggers: { spid: number; groups: number }[]
  /** the clips that go on after a Pause */
  resumed: Set<number>
} {
  const written = new Map(
    animated.map(({ animation }) => [animation, writtenAs(animation, size)] as const),
  )
  // what PowerPoint has: effects with a preset that play with the slide or on a click
  // (loops, hover and scroll steps are left out, and listed in the notice)
  const played = animated.filter(({ animation: a }) => {
    const ok = (a.trigger === 'auto' || a.trigger === 'click') && !!written.get(a)
    if (!ok) note(a.effect)
    return ok
  })
  /** the shape whose click starts an effect; one that is gone leaves a plain click step */
  const startedBy = ({ trigger, clickOn }: ElementAnimation) => {
    if (trigger !== 'click' || clickOn === undefined) return undefined
    const spid = spidOf(clickOn)
    if (spid === null) note('trigger')
    return spid ?? undefined
  }
  const items = played.map((item, index) => ({ ...item, index, on: startedBy(item.animation) }))
  const starters = [
    ...new Set(
      [...items]
        .sort((a, b) => a.animation.order - b.animation.order || a.index - b.index)
        .flatMap((i) => i.on ?? []),
    ),
  ]
  const rank = ({ on, animation }: (typeof items)[number]) =>
    on !== undefined ? 2 + starters.indexOf(on) : animation.trigger === 'click' ? 1 : 0
  const sorted = byStart(
    items.sort(
      (a, b) => rank(a) - rank(b) || a.animation.order - b.animation.order || a.index - b.index,
    ),
  )
  const out: SlideAnimation[] = []
  /** the sound of each effect written, by its place in `out` (its first part only) */
  const sounds = new Map<SlideAnimation, EffectSound>()
  /** the later paragraphs of By Paragraph builds, written after their group */
  const pending: SlideAnimation[] = []
  let group: string | null = null
  /** the effect written last: a group's one step comes again for each of its children */
  let last: ElementAnimation | null = null
  /** where the slide's own motion paths left each shape, px: a path of the file is from the shape's place */
  const left = new Map<number, Point>()
  /** the clips the last command paused, by sequence: PowerPoint's Play starts a clip again */
  const paused = new Set<string>()
  const resumed = new Set<number>()
  /** where each object's effects begin in `out` */
  const begins: { spid: number; at: number }[] = []
  for (const {
    spid,
    of = '',
    animation,
    media,
    paragraphs,
    waits,
    segments,
    chart,
    box,
    on,
    delay,
  } of sorted) {
    const key = animation.trigger === 'click' ? `click ${on ?? ''} ${animation.order}` : 'auto'
    const first = key !== group
    if (first) out.push(...pending.splice(0))
    if (on !== undefined && begins.at(-1)?.spid !== on) begins.push({ spid: on, at: out.length })
    group = key
    // a group's step on its next child plays with the one before, not its delay later
    const again = animation === last
    last = animation
    const step = {
      spid,
      trigger: !first ? 'withPrev' : key === 'auto' ? 'afterPrev' : 'onClick',
      delayMs: again ? 0 : delay,
    } as const
    const from = on === undefined ? left.get(spid) : undefined
    const path = animation.path && from ? movedPath(animation.path, from) : animation.path
    if (path && on === undefined && animation.effect === 'path') left.set(spid, pathEnd(path))
    const clip = `${spid} ${on}`
    const goesOn = animation.effect === 'play' && paused.has(clip)
    if (goesOn) resumed.add(spid)
    if (animation.effect === 'pause') paused.add(clip)
    else if (MEDIA_COMMANDS.has(animation.effect)) paused.delete(clip)
    const { kept, less } = fileEffect(effects, of, from ? { ...animation, path } : animation, size)
    if (kept) {
      const xml = kept.presetXml
        ?.replace(/(<p:spTgt\s[^>]*\bspid=")\d+/g, (_, head) => head + spid)
        // a build group of its own: the file's number may be another effect's by now
        .replace(/^(<p:par>\s*<p:cTn\b[^>]*?\sgrpId=")\d+/, (_, head) => head + (1e6 + out.length))
      const effect: SlideAnimation = { ...kept, ...step, ...(xml && { presetXml: xml }) }
      if (animation.sound !== undefined) sounds.set(effect, animation.sound)
      out.push(effect)
      continue
    }
    const preset = from && path ? writtenAs({ ...animation, path }, size)! : written.get(animation)!
    // effects PowerPoint plays as another one; a group's wipe clips each child on its own
    if (
      preset.lossy ||
      less ||
      segments ||
      (again && (preset.effect === 'wipe' || preset.effect === 'wipeOut'))
    )
      note(animation.effect)
    // a wipe or a fly from the side the element names (docs/spec/motion.md, 2.1, 9.7 and 9.9),
    // a wipe out towards it; so are a dragged window's fly and an annotation's wipe (9.8)
    const sided =
      preset.effect === 'wipe' ||
      preset.effect === 'flyIn' ||
      ['window-drag', 'annotate'].includes(animation.effect)
    // a wipe's side is always written: PowerPoint's own default is the bottom, ours the left
    // a block slams from its nearest edge, a grid slide along its axis (2.2, 2.7)
    const own =
      animation.effect === 'block-slam' && box
        ? slamSide({
            box: { ...box, rotation: 0 },
            page: size,
            params: animation.params ?? {},
          } as Parameters<typeof slamSide>[0])
        : animation.effect === 'grid-slide'
          ? animation.params?.axis === 'y'
            ? 'top'
            : 'left'
          : undefined
    const side = sided
      ? (animation.params?.from ?? own ?? (animation.effect === 'wipe' ? 'left' : undefined))
      : preset.effect === 'wipeOut'
        ? (animation.params?.to ?? 'left')
        : undefined
    const direction =
      side === 'left' || side === 'right' || side === 'top' || side === 'bottom'
        ? side
        : preset.direction
    const effect: SlideAnimation = {
      ...step,
      effect: goesOn ? 'mediaPause' : preset.effect,
      ...(direction ? { direction } : {}),
      ...(preset.variant ? { variant: preset.variant } : {}),
      ...(preset.pathPreset
        ? { motionPath: preset.motionPath, pathPreset: preset.pathPreset }
        : animation.effect === 'path' && path
          ? { motionPath: slidePath(path, size.width, size.height) }
          : {}),
      durationMs: animation.duration,
      ...(media && MEDIA_COMMANDS.has(animation.effect) ? { mediaKind: media } : {}),
    }
    if (animation.effect === 'chart-grow' && chart && chart.categories > 0) {
      const build = chartBuild(effect, chart, staggerOf(animation))
      if (animation.sound !== undefined) sounds.set(build[0]!, animation.sound)
      out.push(...build)
      continue
    }
    const chartStep = animation.params?.chartStep
    if (chart && chartStep === 'gridLegend') effect.chart = { step: chartStep }
    if (chart && (chartStep === 'ptInSeries' || chartStep === 'ptInCategory'))
      effect.chart = {
        step: chartStep,
        series: Number(animation.params!.series),
        category: Number(animation.params!.category),
      }
    const [head, ...rest] = paragraphs ?? []
    const lead = head === undefined ? effect : { ...effect, paragraph: head }
    if (animation.sound !== undefined) sounds.set(lead, animation.sound)
    out.push(lead)
    for (const [i, paragraph] of rest.entries())
      pending.push({
        ...effect,
        paragraph,
        trigger: key === 'auto' ? 'afterPrev' : 'onClick',
        // the engine counts from the end of the first letter: the others are to play too
        delayMs: key === 'auto' ? (waits?.[i] ?? 0) : 0,
      })
  }
  out.push(...pending)
  const triggers = begins.map(({ spid, at }, i) => ({
    spid,
    groups: out.slice(at, begins[i + 1]?.at).filter((a) => a.trigger === 'onClick').length,
  }))
  return { anims: out, sounds: out.map((a) => sounds.get(a)), triggers, resumed }
}

/** PowerPoint's three transition speeds, nearest to the duration */
const speed = (ms: number) => (ms <= 600 ? 'fast' : ms <= 875 ? 'med' : 'slow')

/** The shape an element was written as, its first when it is several; null when the master
 * draws it, as PowerPoint starts no effect by a click on that. */
type SpidOf = (id: string) => number | null | undefined

/**
 * The slide's main sequence, and those that clicks on objects start, from these animated
 * shapes (an empty list clears them). Held sequences (triggers.ts) stay as they are. `effects`:
 * those of the file this is saved onto. Returns the clips a click lets go on after a Pause.
 */
export function writeTiming(
  opened: OpenedPptx,
  index: number,
  animated: Animated[],
  notice: ExportNotice[],
  spidOf: SpidOf,
  effects?: FileEffects,
): Set<number> {
  const slide = opened.deck.slides[index]!
  const targets = new Set<number>()
  const collect = (elements: SlideElement[]) => {
    for (const element of elements) {
      const spid = elementSpid(element)
      if (spid != null) targets.add(spid)
      if (element.type === 'group') collect(element.children)
    }
  }
  collect(slide.elements)
  const media = readMediaTiming(slide.bodySuffix, { preserveXml: true }).filter((m) =>
    targets.has(m.spid),
  )
  const { anims, sounds, triggers, resumed } = timing(
    animated,
    (effect) => notice.push({ page: index, kind: 'animation-effect', element: effect }),
    {
      // whole pixels, as the import has them
      width: Math.round(opened.deck.size.cx / EMU_PER_PX),
      height: Math.round(opened.deck.size.cy / EMU_PER_PX),
    },
    spidOf,
    effects,
  )
  const body = normalizedTimingXml(slide.bodySuffix)
  const rest = withoutTriggers(body)
  if (triggers.length || rest !== body) {
    slide.bodySuffix = patchSlideTimingXml(rest, anims)
    slide.structureDirty = true
  } else setSlideAnimations(slide, anims)
  // The engine can rebuild unfamiliar timing roots; clip loops still belong to
  // their surviving shapes even when that rebuild replaces the original tree.
  slide.bodySuffix = playPastClicks(patchMediaTimingXml(slide.bodySuffix, media), resumed)
  // the effects' sounds, in the engine's effect order (docs/spec/sound-effects.md)
  writeEffectSounds(opened, slide, sounds)
  if (triggers.length) slide.bodySuffix = splitTriggers(slide.bodySuffix, triggers)
  return resumed
}

/** PowerPoint's move for each side a page comes from */
const AWAY: Record<string, string> = { left: 'r', right: 'l', top: 'd', bottom: 'u' }

/** each sided transition's own side when `from` is not set (its played keyframes') */
const OWN_SIDE: Record<string, string> = {
  wipe: 'left',
  push: 'right',
  cover: 'right',
  uncover: 'right',
}

/** a plain transition's effect options as PowerPoint's attributes, or null */
function transitionOptions(t: NonNullable<Page['transition']>): string | null {
  if (t.effect === 'fade') return t.params?.through === 'black' ? ' thruBlk="1"' : null
  const own = OWN_SIDE[t.effect]
  if (!own) return null
  const from = String(t.params?.from ?? own)
  return ` dir="${AWAY[from] ?? AWAY[own]}"`
}

/**
 * The page transition with its speed, or none. A transition the engine does not write
 * (the kitsch family's, docs/spec/motion.md, 9.8; batch 1's and batch 2's, 9.7 and 9.10)
 * becomes its nearest one, `note`d when PowerPoint plays another; a batch-2 transition
 * PowerPoint 2010 or 2013 has is written as its own, with the nearest as the fallback.
 */
export function writeTransition(
  opened: OpenedPptx,
  index: number,
  transition: Page['transition'],
  note: (effect: string) => void = () => undefined,
  sound?: EffectSound,
): void {
  const live = opened.deck.slides[index]!
  const effect = transition?.effect
  const nearest = effect ? TRANSITIONS[effect]?.pptx : undefined
  const native = effect ? NATIVE_TRANSITIONS[effect] : undefined
  if (effect && nearest?.lossy) note(effect)
  if (sound === undefined) setSlideTransitionSound(opened, index, { kind: 'none' })
  const before = live.bodySuffix
  setPlainTransition(
    live,
    effect === 'uncover' ? 'pull' : nearest?.lossy || native ? nearest!.effect : effect,
  )
  // the effect options PowerPoint has: a side (its dir is the way the move goes, away from
  // the side the new page comes from) and a fade through black
  const options = effect && !nearest?.lossy && !native ? transitionOptions(transition!) : null
  if (options)
    live.bodySuffix = live.bodySuffix.replace(
      /(<p:transition\b[^>]*>)<p:(fade|wipe|push|cover|pull)\b[^>]*\/>/,
      (_m, open: string, kind: string) => `${open}<p:${kind}${options}/>`,
    )
  if (native && transition) {
    // p14:dur is an unsigned int of ms
    const ms = Math.max(0, Math.round(transition.duration))
    const spd = speed(transition.duration)
    live.bodySuffix = live.bodySuffix.replace(
      /<p:transition\b([^>]*)>([\s\S]*?)<\/p:transition>/,
      (_m, attrs: string, inner: string) =>
        '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
        `<mc:Choice xmlns:${native.ns}="${native.ns === 'p14' ? P14 : P15}" Requires="${native.ns}">` +
        `<p:transition${attrs} xmlns:p14="${P14}" spd="${spd}" p14:dur="${ms}">${native.xml}</p:transition>` +
        `</mc:Choice><mc:Fallback><p:transition${attrs} spd="${spd}">${inner}</p:transition></mc:Fallback>` +
        '</mc:AlternateContent>',
    )
  } else if (transition) {
    // PowerPoint's p159 namespace (2015/09)
    if (effect === 'morph')
      live.bodySuffix = live.bodySuffix.replace(
        'xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/main"',
        'xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main"',
      )
    setSlideTransitionOptions(live, { durationMs: transition.duration })
  }
  // the page's sound, also without a transition (docs/spec/sound-effects.md)
  writeTransitionSound(opened, live, sound)
  if (/<p:stSnd\b/.test(before))
    cleanupSupersededSlideResources(opened, live, before, patchSlideXml(live))
}

/**
 * A page whose automatic steps start at absolute times (`at`, docs/spec/video.md, 1) as a
 * copy whose steps are a chain, which PowerPoint plays, and a slide with a timeline with its
 * pause points as clicks; any other page as it is
 */
export function chained(page: Page): Page {
  if (page.timeline) return clicksOnly(page, true)
  const timed = (els: readonly CanvasElement[]): boolean =>
    els.some(
      (el) =>
        effectsOf(el).some((a) => a.at !== undefined) ||
        (el.type === 'group' && timed(el.children)),
    )
  if (!timed(page.elements)) return page
  const copy = JSON.parse(JSON.stringify(page)) as Page
  toChain(copy, { times: false })
  return copy
}
