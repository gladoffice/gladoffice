// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { didYouMean, OpError, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { keyframesGuide } from './keyframes-guide'
import { checkSteppedEases } from './kf-step-ease'
import { effectRow } from '../animation/catalogue'
import {
  CAMERA_NAMES,
  EFFECT_NAMES,
  TRANSITION_NAMES,
  TRIGGER_NAMES,
  checkPageMotion,
  categoryOf,
  checkedTrigger,
} from './motion-catalog'
import {
  MEDIA_EFFECTS,
  effectsOf,
  freshEffect,
  nextOrder,
  setEffects,
  setTransition,
  transitionToAll,
} from '../animation/effects'
import { AT_MAX, validParams } from '../animation/params'
import { stopsProblem } from '../animation/effects/chart-focus'
import { buildTimeline, listedSteps, moveStep, pageContext } from '../animation/timeline'
import { sequenceClashes } from '../animation/sequence'
import { toClicks, toTimeline } from '../animation/slide-clicks'
import { fitTimeline } from '../animation/slide-timeline'
import { SCENE_MAX, SCENE_MIN, clampTime } from '../video/model'
import { SFX_IDS, isSfxId, type SfxId } from '@gladoffice/music-core/sfx-ids'
import { replaceAll } from '../find/find'
import { applyFooter, footerOf, type FooterOptions } from '../footer/footer'
import { findLayout, layoutsOf } from '../layouts/layouts'
import { placeOnLayout } from '../masters/masters'
import { addSection, moveSection, removeSection, sectionRanges } from '../sections/sections'
import type {
  ArtboardDocument,
  CanvasElement,
  DocTheme,
  ElementAnimation,
  Page,
  ThemeColorSlot,
} from '../types'
import { movePage } from '../utils/arrange'
import { setShowLoop } from '../utils/pages'
import { setCameraHidden, setCameraLook } from '../talk/camera'
import { TALK_CORNERS, TALK_SHAPES, TALK_SIZES } from '../types-show'
import { resolveKind } from '../export/html/kind'
import { LIMITS } from '../export/glad-limits'
import {
  copyBackground,
  hideBackgroundGraphics,
  resetBackground,
  setBackgroundFill,
  setBackgroundPicture,
} from '../utils/background'
import { applyTheme, THEME_SLOTS, THEMES, themeOf } from '../utils/theme'
import {
  element,
  elementId,
  fill,
  pageIndex,
  pageRef,
  picture,
  pictureOf,
  fontName,
  texture,
  textureOf,
  type OpContext,
  type OpRecord,
} from './op-common'

/**
 * Slide ops of the design catalog (design-ops.ts): transitions, animations, layouts,
 * slide order and visibility, backgrounds, theme, Find and Replace, Header and Footer and
 * sections. Each runs the editor's own edit (the Animations pane's, the store's page
 * commands, the dialogs' pure modules).
 */

/** the text effects with their own parameters (docs/spec/motion.md, 9.35) */
const TEXT_EFFECTS = ['text-rise', 'text-blur', 'text-pop', 'word-swap', 'text-stream'] as const
/** the effects that play on a chart's parts (docs/spec/motion/build-batches.md, 9.10, Chart focus) */
const CHART_EFFECTS = ['chart-grow', 'chart-focus'] as const
const effect = z
  .enum(EFFECT_NAMES)
  .describe(
    'an effect id of the Animate panel (guide effects lists all, with triggers and params). Common: entrance fade, rise, fly-up/down/left/right, zoom, scale-in, wipe, typewriter, count-up, draw-on; emphasis pulse, spin, grow, teeter; exit disappear, fade-out, fly-out-*, wipe-out (its params.to, as read shows it, is the side the edge starts from), zoom-out, shrink-turn; path (with path); media only play, pause, stop; charts only chart-grow, chart-focus (a pointer tour: guide animation); custom keyframes (guide keyframes)',
  )
const motionPath = z
  .string()
  .max(4000)
  .regex(/^M[\d\s.,MLCZmlcz-]*$/)
  .describe('effect path: SVG path data (M, L, C, Z) in page px from where the element is')
/** a built-in sound (docs/spec/sound-effects.md); null removes it */
const sound = z
  .string()
  .refine(isSfxId, {
    error: ({ input }) => {
      const guess = didYouMean(String(input), SFX_IDS)
      return `unknown sound "${input}"${guess ? ` (did you mean "${guess}"?)` : ''}`
    },
  })
  .nullable()
  .describe(
    'a built-in sound it plays as it starts, by id (sound_search); null: none',
  ) as unknown as z.ZodType<SfxId | null>
const timing = {
  trigger: z
    .enum(TRIGGER_NAMES)
    .optional()
    .describe(
      "auto: with the page or the previous effect; click: on the next click; loop, hover (websites, apps), scroll (websites): as the effect allows (guide effects). Default: auto for an element's first effect, else click, or the effect's own",
    ),
  clickOn: elementId
    .nullable()
    .optional()
    .describe(
      "presentations: the element of the same page a click on which starts it, in any order with the slide's own clicks (trigger click; null: any click)",
    ),
  duration: z.number().min(0).max(20000).optional().describe('ms (default: the effect’s own)'),
  delay: z.number().min(0).max(10000).optional().describe('ms'),
  path: motionPath.optional(),
  byParagraph: z.boolean().optional().describe('a text box builds paragraph by paragraph'),
  sound: sound.optional(),
  params: z
    .record(
      z.string(),
      z.union([z.number().describe('ms, px, % or degrees by name, any'), z.string(), z.boolean()], {
        error: 'a number, a text or true|false (a list, as kf, is JSON text: "[{…}]")',
      }),
    )
    .optional()
    .describe("the effect's own, replacing its others ({}: none; guide animation)"),
  at: z
    .number()
    .min(0)
    .max(AT_MAX)
    .nullable()
    .optional()
    .describe("an automatic step's absolute start on the scene's clock, ms (null: none)"),
}
const themeColor = z.string().regex(/^#[0-9a-f]{6}$/i)

/** the `guide keyframes` topic: the full reference of the keyframes effect (keyframes-guide.ts) */
export const KEYFRAMES_TOPIC: GuideTopic = {
  name: 'keyframes',
  summary: 'effect fields, easings, params',
  text: keyframesGuide,
}

/** the `guide animation` lines after its ops: what `params` and `at` take */
export const ANIMATION_NOTES = [
  "params (addAnimation, setAnimation): an effect's own settings, as design read shows them; given, they replace the effect's others. At most 16 names, each a number, true or false, or text of up to 200 characters.",
  "text-rise, text-blur, text-pop: params.stagger (ms between segments, 0-500), params.distance (how far each segment travels, % of its height, 0-300), params.blur (px each segment starts blurred, 0-40); absent: the effect's own look.",
  'word-swap (text boxes): one text shows other words in turn in its place, then its own text. params.words: those words, separated by | (at most 12 words, 200 characters); a text "Stories" with words "Ideas|Brands" shows Ideas, Brands, Stories. params.swap: ms each change takes (100-1000, default 300); params.split: none or grapheme (each letter params.stagger ms after the one before). Default duration 2400 ms.',
  'text-stream (text boxes): an AI answer streaming in: the letters arrive in seeded bursts of 1-4 every 40-85 ms, each blurring in over 140 ms, with a glowing dot riding after the last one shown (params.color, a CSS colour, default the text colour; params.size, px 0-40, default 8, 0 none); params.pause: ms 0-2000 (default 100) after a line break. The bursts keep their own pace (about 25 ms a letter) and the text then holds; a text too long for the duration is paced faster to end with it. Default duration 1600 ms.',
  "card-flip: params.axis (x or y), params.from (start angle, degrees 30-180), params.depth (perspective as a multiple of the card's longer side, 1-10, default 4)",
  "keyframes (Custom motion): params.kf is JSON text of a list of 1-64 keyframes {offset 0-1, x, y (px), scale, rotate (degrees), opacity 0-1, blur (px, 0-200), skewX, skewY (degrees, -89-89), brightness and saturate (0-4, rest 1: its own grade), a clip, ease}, up to 131072 characters (every field, easing and param with an example: guide keyframes). The clip is one shape for the whole list, as clipShape (guide elements): inset [top, right, bottom, left] (%) with round (corner px), circle [r, cx, cy], ellipse [rx, ry, cx, cy] or polygon [x, y, …] (every polygon of the list with as many points). It replaces the element's clipShape; on a group the children move under it, so moving circle cx, cy slides a window over a still scene and growing r opens an iris. circle, ellipse, polygon and round hold their nearest keyframe before the first and after the last.",
  'keyframes extras: keyframes may also name rx, ry (a 3-D turn, degrees, -3600-3600) with perspective (its depth, px 200-20000, rest 1600; 600-900 for a strong flip or tilt) and sx, sy (width or height alone, 0-100); ease may also be spring(z,w) (damping 0.05-4, frequency 1-100), back(s) (0-10; 1.7 overshoots about 10 %) or elastic(n) (0.5-20 wobbles). params.origin "x y" (% of the box, -1000-1000) is the point turns and scales keep still ("0 100" the bottom-left corner, "50 -40" a hook above). params.noise (px, 0-1000), noiseTurn (degrees, 0-180), noiseHz (0.05-10, default 0.7) and seed add a smooth seeded drift that eases in and out. params.add true adds the step to the element\'s other steps (x, y and rotate add, scale multiplies; it names nothing else): a handheld or floating hold is kf [{"offset":0}], add true, noise 6, noiseTurn 0.6 over the whole scene.',
  'draw-on (lines and shape strokes): params.direction forward (default), reverse (from the end) or center (from the middle out); params.from, params.to (0-1, default 0 and 1): the stretch of the stroke drawn, kept once drawn. A ray drawn from its far end: {"effect": "draw-on", "params": {"direction": "reverse"}}; the middle 60 % of a band: {"params": {"from": 0.2, "to": 0.8, "direction": "center"}}.',
  'chart-focus (charts): a pointer tour on the chart\'s parts, an emphasis. params.stops: stops \'ms:target\' separated by spaces, ms from the run\'s start, ascending, at most 64, each the whole state from its time: - (nothing pointed), c (category c, 0-based: it stays full, the others dim to params.dim 0.3, one band behind it slides there over params.glide ms, default 450, ending at the stop\'s time), c/s (series s engaged: it stays full in every category, the others drop to params.seriesDim 0.17, 0.5 inside category c); ~k after either: the line (params.line, default -1: the first series drawn as a line) blends to series k\'s values over params.blend ms (default 300), both with a value at every category. A stop without /s releases the series, one without ~k brings the line back. Empty stops: each category in turn. Whatever is on lets go over the run\'s last 250 ms; params.band false: no band. Duration 4000 by default: set it to cover the tour. Example on a combo chart of quarters Q1-Q4 (series 0-3) and a line of the year\'s share (series 4) beside Q3\'s share (series 5): addAnimation {"id":"chart","effect":"chart-focus","at":7200,"duration":5800,"params":{"stops":"300:8 1300:8 2300:17 3200:17/2~5 4300:19/2~5 5200:-","line":4}}.',
  'path: params.orient true turns the element along its path; params.facing is the way the drawing points at rest, degrees (0 right, -90 up).',
  "at: the ms on the scene's clock an automatic step starts at, whatever its order, delay and element time (videos, slides with a timeline): it counts from the scene's start, not from the element's time start. Later steps without one count their delays from it. null removes it. Before its step starts, a keyframes element shows its first keyframe (guide keyframes).",
]

export const SLIDE_OP_SCHEMAS = {
  setTransition: z
    .object({
      op: z.literal('setTransition'),
      page: pageRef,
      effect: z
        .enum(TRANSITION_NAMES)
        .describe('none removes it; the transitions a document offers: guide effects'),
      duration: z.number().min(100).max(3000).optional().describe('ms (default 600)'),
      params: timing.params.describe(
        "the transition's own options (guide effects), replacing its others ({}: none)",
      ),
      advanceAfter: z
        .number()
        .min(0)
        .nullable()
        .optional()
        .describe('advance by itself after this many ms; null: on a click only'),
      sound: sound
        .optional()
        .describe('the sound played as the page appears, also with effect none (null: none)'),
      all: z
        .boolean()
        .optional()
        .describe('then give every page this transition, sound and timing'),
    })
    .describe("A page's transition in the show, and when it advances"),
  setCamera: z
    .object({
      op: z.literal('setCamera'),
      page: pageRef,
      move: z.enum(CAMERA_NAMES).nullable().describe('the camera move (guide effects); null: none'),
      amount: z
        .number()
        .min(0)
        .max(0.1)
        .optional()
        .describe(
          "share of the page width a layer at depth 1 moves (push-in, pull-out: the page's scale change; rack-focus: its blur), default the move's own",
        ),
      direction: z.enum(['right', 'left', 'up', 'down']).optional(),
      duration: z
        .number()
        .min(0)
        .max(120000)
        .optional()
        .describe('ms (default: the page’s own time)'),
    })
    .describe(
      "A page's camera move (Animate › Camera): the page drifts, pushes in or pulls out while it shows",
    ),
  setSlideTimeline: z
    .object({
      op: z.literal('setSlideTimeline'),
      page: pageRef,
      length: z
        .number()
        .min(SCENE_MIN)
        .max(SCENE_MAX)
        .nullable()
        .optional()
        .describe(
          "the clock's length, ms (default: kept, or what the slide's animations take); null takes the timeline off: each pause point becomes a click",
        ),
      segments: z
        .array(
          z.object({
            start: z.number().min(0).max(SCENE_MAX).describe('ms; the first segment starts at 0'),
            notes: z.string().max(20000).optional().describe('its speaker notes'),
          }),
        )
        .min(1)
        .max(200)
        .optional()
        .describe(
          'replaces the segments: every start after the first is a pause point, where the show waits for a click; at least 100 ms apart',
        ),
      times: z
        .array(
          z.object({
            id: elementId,
            start: z.number().min(0).optional().describe('ms it appears at'),
            end: z.number().min(0).optional().describe('ms it goes at'),
          }),
        )
        .max(500)
        .optional()
        .describe('when elements of the slide are there (neither start nor end: all the time)'),
    })
    .describe(
      "A deck's slide plays on a clock and waits for a click at each pause point. The first use turns its clicks into pause points; then place steps with at (addAnimation, setAnimation)",
    ),
  addAnimation: z
    .object({ op: z.literal('addAnimation'), id: elementId, effect, ...timing })
    .describe(
      'Add an animation effect to an element, after everything on its page (trigger default: auto for its first effect, else click). Returns its index on the element. keyframes: guide keyframes',
    ),
  setAnimation: z
    .object({
      op: z.literal('setAnimation'),
      id: elementId,
      index: z.number().int().min(0).describe("0-based index of the element's effect"),
      effect: effect.optional(),
      ...timing,
    })
    .describe("Change one of an element's animation effects"),
  removeAnimation: z
    .object({
      op: z.literal('removeAnimation'),
      id: elementId,
      index: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("0-based index of the element's effect (default: every one)"),
    })
    .describe("Remove an element's animation effect, or all of them"),
  reorderAnimation: z
    .object({
      op: z.literal('reorderAnimation'),
      page: pageRef,
      step: z.number().int().min(0).describe("a step's index in design read's page animations"),
      dir: z.enum(['earlier', 'later']),
    })
    .describe('Move an animation step (with the steps it plays with) one place in the play order'),
  setSlideLayout: z
    .object({
      op: z.literal('setSlideLayout'),
      page: pageRef,
      layout: z.string().min(1).describe('layout id or name (design read layouts)'),
    })
    .describe(
      "Change a slide's layout: placeholders move to the layout's boxes by role, missing ones are added empty, other elements stay",
    ),
  moveSlide: z
    .object({
      op: z.literal('moveSlide'),
      page: pageRef,
      to: z.number().int().min(0).describe('0-based destination index'),
    })
    .describe('Move a page (slide) to another position'),
  setHidden: z
    .object({ op: z.literal('setHidden'), page: pageRef, hidden: z.boolean() })
    .describe('Hide a slide from the show (it stays in the deck) or show it again'),
  setNotes: z
    .object({ op: z.literal('setNotes'), page: pageRef, text: z.string().max(20000) })
    .describe(
      "Set a page's notes (\"\" removes them): a slide's speaker notes; a video scene's notes, read by design check: lines key <ms>, breath <from>-<to>, explainer, hero, and palette spectrum or palette data (a page whose colours each stand for a quantity)",
    ),
  setBackground: z
    .object({
      op: z.literal('setBackground'),
      page: pageRef,
      reset: z.boolean().optional().describe('first: white, no picture, background graphics shown'),
      fill: fill.optional(),
      picture: picture.nullable().optional().describe('a picture over the fill; null removes it'),
      texture: texture.optional().describe('or a procedural texture over the fill'),
      hideGraphics: z
        .boolean()
        .optional()
        .describe('hide the shapes the slide master drew (Hide background graphics)'),
      all: z.boolean().optional().describe('then give every page this background'),
    })
    .describe('Format Background: solid or gradient fill, picture, background graphics'),
  applyTheme: z
    .object({
      op: z.literal('applyTheme'),
      theme: z
        .enum(THEMES.map((t) => t.name!) as [string, ...string[]])
        .optional()
        .describe('a built-in theme to start from (default: the current theme)'),
      name: z.string().min(1).optional(),
      colors: z
        .record(z.string(), themeColor)
        .optional()
        .describe('"#rrggbb" for any of dk1 lt1 dk2 lt2 accent1–accent6 hlink folHlink'),
      majorFont: fontName.optional().describe('heading font family'),
      minorFont: fontName.optional().describe('body font family'),
    })
    .describe(
      "Apply a theme to the whole document: colours equal to the old theme's slots and text in its fonts take the new ones",
    ),
  findReplace: z
    .object({
      op: z.literal('findReplace'),
      find: z.string().min(1),
      replace: z.string(),
      matchCase: z.boolean().optional().describe('default true'),
      wholeWords: z.boolean().optional(),
      page: pageRef.optional().describe('only this page (default: every page)'),
    })
    .describe(
      'Replace text everywhere (text boxes, groups, table cells), keeping run styles. Returns how many',
    ),
  applyHeaderFooter: z
    .object({
      op: z.literal('applyHeaderFooter'),
      page: pageRef
        .optional()
        .describe('0-based index or id of the only slide (default: every slide)'),
      footer: z.union([z.string().min(1), z.literal(false)]).optional(),
      slideNumber: z.boolean().optional(),
      date: z
        .union([z.literal('auto'), z.string().min(1), z.literal(false)])
        .optional()
        .describe('"auto" updates by itself, other text is fixed, false removes it'),
      notOnTitle: z.boolean().optional().describe("don't show on title slides"),
    })
    .describe(
      'Header and Footer: the date, footer text and slide number boxes; unset fields keep what the slide shows',
    ),
  addSection: z
    .object({
      op: z.literal('addSection'),
      page: pageRef.describe('its first slide: a 0-based index or id'),
      name: z.string().min(1).max(LIMITS.name),
    })
    .describe('Start a section at a slide. Returns its id'),
  renameSection: z
    .object({
      op: z.literal('renameSection'),
      id: z.string(),
      name: z.string().min(1).max(LIMITS.name),
    })
    .describe('Rename a section'),
  removeSection: z
    .object({
      op: z.literal('removeSection'),
      id: z.string(),
      withSlides: z.boolean().optional().describe('delete its slides too (default: keep them)'),
    })
    .describe('Remove a section'),
  moveSection: z
    .object({ op: z.literal('moveSection'), id: z.string(), dir: z.enum(['up', 'down']) })
    .describe('Move a section with its slides past the neighbouring section'),
  setShowSettings: z
    .object({
      op: z.literal('setShowSettings'),
      loop: z
        .boolean()
        .optional()
        .describe('Loop until Esc: after the last slide the show starts again at the first'),
      camera: z
        .object({
          corner: z.enum(TALK_CORNERS).optional(),
          size: z.enum(TALK_SIZES).optional(),
          shape: z.enum(TALK_SHAPES).optional(),
          place: z
            .array(z.number().min(0).max(1))
            .length(2)
            .optional()
            .describe('in place of corner: [x, y] as shares of the free room, 0.5 is the middle'),
          hidden: z
            .array(z.number().int().min(0).describe('0-based slide index'))
            .optional()
            .describe('slides without it'),
        })
        .optional()
        .describe('the camera picture of the recorded talk'),
    })
    .describe("A deck's Set Up Slide Show settings; unset fields keep the setting"),
  removeRecording: z
    .object({
      op: z.literal('removeRecording'),
      only: z.literal('camera').optional().describe('its camera picture, not the talk'),
    })
    .describe('Delete the recorded talk of a deck'),
} as const

type SlideOp = {
  [K in keyof typeof SLIDE_OP_SCHEMAS]: z.infer<(typeof SLIDE_OP_SCHEMAS)[K]>
}[keyof typeof SLIDE_OP_SCHEMAS]

type Timing = Partial<Pick<ElementAnimation, 'trigger' | 'duration' | 'delay' | 'path'>> & {
  clickOn?: string | null
  byParagraph?: boolean
  sound?: SfxId | null
  params?: Record<string, number | string | boolean>
  at?: number | null
}

/** the trigger asked for: `clickOn` names an element of the page and means a click */
function askedTrigger(doc: ArtboardDocument, page: Page, { clickOn, trigger }: Timing) {
  if (!clickOn) return trigger
  if (trigger !== undefined && trigger !== 'click')
    throw new OpError('clickOn is for effects with trigger click')
  if (categoryOf(doc) !== 'presentation') throw new OpError('clickOn is for presentations')
  if (element(doc, clickOn).page !== page)
    throw new OpError(`clickOn: element "${clickOn}" is on another page`)
  return 'click'
}

/** an effect with its timing changed, checked against its element */
function timed(
  a: ElementAnimation,
  t: Timing,
  type: string,
  text: boolean,
  lenient: { bestEffort: boolean; warnings: string[] },
): ElementAnimation {
  const next: ElementAnimation = { ...a }
  if (t.trigger !== undefined) next.trigger = t.trigger
  if (t.clickOn) next.clickOn = t.clickOn
  else if (t.clickOn === null || next.trigger !== 'click') delete next.clickOn
  if (t.duration !== undefined) next.duration = t.duration
  if (t.delay !== undefined) next.delay = t.delay
  if (t.path !== undefined) next.path = t.path
  if (t.sound === null) delete next.sound
  else if (t.sound !== undefined) next.sound = t.sound
  if (t.byParagraph !== undefined) {
    if (!text) throw new OpError('byParagraph is for text boxes')
    if (t.byParagraph) next.byParagraph = true
    else delete next.byParagraph
  }
  if (t.params !== undefined) {
    // the .glad parser's own rules (animation/params.ts)
    if (!validParams(t.params))
      throw new OpError(
        "params: at most 16 names of up to 40 characters, each a number, true or false, or text of up to 200 characters (a keyframes effect's kf up to 49152)",
      )
    if (Object.keys(t.params).length) next.params = { ...t.params }
    else delete next.params
  }
  // a stepped ease plays a whole step, never a keyframe's segment (video.md, 5)
  if (next.effect === 'keyframes' && next.params && t.params !== undefined)
    next.params = checkSteppedEases(next.params, lenient.bestEffort, lenient.warnings)
  if (t.at === null) delete next.at
  else if (t.at !== undefined) next.at = t.at
  if (next.at !== undefined && next.trigger !== 'auto')
    throw new OpError('at is for automatic steps (trigger auto)')
  // a scroll scrub can play a motion path (docs/spec/motion.md, 9.11)
  if (next.effect !== 'path' && !(next.effect === 'scroll-scrub' && next.params?.of === 'path'))
    delete next.path
  else if (!next.path) throw new OpError(`${next.effect} along a path needs path (SVG path data)`)
  if ((TEXT_EFFECTS as readonly string[]).includes(next.effect) && !text)
    throw new OpError(`${next.effect} is for text boxes`)
  if (MEDIA_EFFECTS.includes(next.effect) && type !== 'media')
    throw new OpError(`${next.effect} is for video and audio`)
  if ((CHART_EFFECTS as readonly string[]).includes(next.effect) && type !== 'chart')
    throw new OpError(`${next.effect} is for charts`)
  const only = effectRow(next.effect)?.only
  if (only && !(only as readonly string[]).includes(type))
    throw new OpError(`${next.effect} is for ${only.join(', ')} elements`)
  return next
}

/** a chart-focus tour's stops read against its chart (docs/spec/motion/build-batches.md, Chart focus) */
function focusChecked(el: CanvasElement, a: ElementAnimation): ElementAnimation {
  if (a.effect !== 'chart-focus' || el.type !== 'chart') return a
  const problem = stopsProblem(a.params?.stops, el.chart.categories.length, el.chart.series.length)
  if (problem) throw new OpError(problem)
  return a
}

function sectionIndex(doc: ArtboardDocument, id: string): number {
  const k = sectionRanges(doc).findIndex((r) => r.section.id === id)
  if (k < 0)
    throw new OpError(`no section "${id}"`, 'target_not_found', {
      available: (doc.sections ?? []).map((s) => s.id),
    })
  return k
}

export function applySlideOp(
  doc: ArtboardDocument,
  op: SlideOp,
  context: OpContext = {},
): OpRecord {
  const lenient = { bestEffort: !!context.bestEffort, warnings: [] as string[] }
  const warned = (r: OpRecord): OpRecord =>
    lenient.warnings.length ? { ...r, warnings: lenient.warnings } : r
  /** a keyframes step that would show its first frame over an earlier step (custom-motion-extras.md 12.12) */
  const clashes = (page: Page, el: CanvasElement) => {
    for (const c of sequenceClashes(buildTimeline(page, pageContext(doc, page)).auto, el.id))
      lenient.warnings.push(
        `"${el.id}" step ${c.index} moves ${c.shared.join(', ')} like an earlier step and also ${c.fresh.join(', ')}: until it starts it shows its first frame over the earlier step; give it only the earlier step's fields, or move ${c.fresh.join(', ')} in a step of its own or on a wrapper group`,
      )
  }
  switch (op.op) {
    case 'setTransition': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if (op.effect !== 'none') checkPageMotion(doc, 'transition', op.effect)
      if (op.params !== undefined && !validParams(op.params))
        throw new OpError('params: at most 16 names, each a number, true or false, or short text')
      setTransition(page, op.effect, op.duration)
      if (page.transition && op.params !== undefined) {
        if (Object.keys(op.params).length) page.transition.params = { ...op.params }
        else delete page.transition.params
      }
      if (op.advanceAfter === null) delete page.advanceAfter
      else if (op.advanceAfter !== undefined) page.advanceAfter = Math.round(op.advanceAfter)
      if (op.sound === null) delete page.transitionSound
      else if (op.sound !== undefined) page.transitionSound = op.sound
      if (op.all) transitionToAll(doc, page)
      return { op: op.op, page: page.id }
    }
    case 'setCamera': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if (op.move === null) {
        delete page.camera
        return { op: op.op, page: page.id }
      }
      checkPageMotion(doc, 'camera', op.move)
      // the panel's picker starts a move afresh; the same move keeps its options
      const { op: _op, page: _page, ...set } = op
      page.camera = { ...(page.camera?.move === op.move ? page.camera : {}), ...set, move: op.move }
      return { op: op.op, page: page.id }
    }
    case 'setSlideTimeline': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if (resolveKind(doc) !== 'deck')
        throw new OpError("a slide timeline is for a deck (a video's scenes have a length)")
      if (op.length === null) {
        if (op.segments || op.times) throw new OpError('length null takes no segments or times')
        toClicks(page)
        return { op: op.op, page: page.id }
      }
      toTimeline(page)
      const length = op.length ?? page.timeline!.length
      page.timeline = fitTimeline({ length, segments: op.segments ?? page.timeline!.segments })!
      for (const { id, ...time } of op.times ?? []) {
        const found = element(doc, id)
        if (found.page !== page) throw new OpError(`"${id}" is not on this slide`)
        const fitted = clampTime(time, length)
        if (fitted) found.el.time = fitted
        else delete found.el.time
      }
      return { op: op.op, page: page.id, duration: page.timeline.length }
    }
    case 'addAnimation': {
      const { el, page } = element(doc, op.id)
      const effects = effectsOf(el)
      // Add Animation: after everything on the page; a second effect waits for a click
      const { op: _op, id: _id, effect: _effect, ...timing } = op
      const asked = askedTrigger(doc, page, op)
      timing.trigger = checkedTrigger(doc, op.effect, asked, effects.length ? 'click' : 'auto')
      const fresh = freshEffect(op.effect, nextOrder(page.elements), timing.trigger)
      setEffects(el, [
        ...effects,
        focusChecked(el, timed(fresh, timing, el.type, el.type === 'text', lenient)),
      ])
      clashes(page, el)
      return warned({ op: op.op, id: el.id, index: effects.length })
    }
    case 'setAnimation': {
      const { el, page } = element(doc, op.id)
      const effects = effectsOf(el).map((a) => ({ ...a }))
      const was = effects[op.index]
      if (!was)
        throw new OpError(
          `element "${op.id}" has ${effects.length} animation effects (index 0-${effects.length - 1})`,
          'out_of_range',
        )
      const { op: _op, id: _id, index: _index, effect: kind, ...timing } = op
      const asked = askedTrigger(doc, page, op)
      if (kind || asked)
        timing.trigger = checkedTrigger(doc, kind ?? was.effect, asked, was.trigger)
      // a new effect takes its own duration unless one is given, as in the Animations pane
      const base =
        kind && kind !== was.effect
          ? {
              ...freshEffect(kind, was.order, was.trigger),
              delay: was.delay,
              ...(was.clickOn && { clickOn: was.clickOn }),
            }
          : was
      effects[op.index] = focusChecked(
        el,
        timed(base, timing, el.type, el.type === 'text', lenient),
      )
      setEffects(el, effects)
      clashes(page, el)
      return warned({ op: op.op, id: el.id })
    }
    case 'removeAnimation': {
      const { el } = element(doc, op.id)
      const effects = effectsOf(el)
      if (!effects.length) throw new OpError(`element "${op.id}" has no animation`)
      if (op.index !== undefined && op.index >= effects.length)
        throw new OpError(
          `element "${op.id}" has ${effects.length} animation effects (index 0-${effects.length - 1})`,
          'out_of_range',
        )
      setEffects(el, op.index === undefined ? [] : effects.filter((_, i) => i !== op.index))
      return { op: op.op, id: el.id }
    }
    case 'reorderAnimation': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      const steps = listedSteps(page).length
      if (op.step >= steps)
        throw new OpError(
          steps ? `page has ${steps} animation steps (0-${steps - 1})` : 'page has no animation',
          'out_of_range',
        )
      moveStep(page, op.step, op.dir === 'earlier' ? -1 : 1)
      return { op: op.op, page: page.id }
    }
    case 'setSlideLayout': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      const layouts = layoutsOf(doc)
      const layout = findLayout(layouts, op.layout)
      if (typeof layout !== 'object')
        throw new OpError(
          layout ? `two layouts are named "${op.layout}": give its id` : `no layout "${op.layout}"`,
          layout ? 'op_rejected' : 'target_not_found',
          { available: layouts.map((l) => l.id) },
        )
      // as Change Layout: the layout's shapes and its placeholders' styles come along
      placeOnLayout(doc, page, layout)
      return { op: op.op, page: page.id }
    }
    case 'moveSlide': {
      const from = pageIndex(doc, op.page)
      if (op.to >= doc.pages.length)
        throw new OpError(`to ${op.to} out of range (0-${doc.pages.length - 1})`, 'out_of_range')
      const id = doc.pages[from]!.id
      if (from !== op.to) movePage(doc, from, op.to)
      return { op: op.op, page: id }
    }
    case 'setHidden': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if (op.hidden) page.hidden = true
      else delete page.hidden
      return { op: op.op, page: page.id }
    }
    case 'setNotes': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if (op.text) page.notes = op.text
      else delete page.notes
      return { op: op.op, page: page.id }
    }
    case 'setBackground': {
      const page = doc.pages[pageIndex(doc, op.page)]!
      if (
        !op.reset &&
        op.fill === undefined &&
        op.picture === undefined &&
        op.texture === undefined &&
        op.hideGraphics === undefined &&
        !op.all
      )
        throw new OpError('give reset, fill, picture, texture, hideGraphics or all')
      if (op.picture !== undefined && op.texture !== undefined)
        throw new OpError('give picture or texture, not both')
      if (op.reset) resetBackground(doc, page)
      if (op.fill !== undefined) setBackgroundFill(page, op.fill)
      if (op.picture === null) setBackgroundPicture(page, undefined)
      else if (op.picture) setBackgroundPicture(page, pictureOf(doc, op.picture))
      else if (op.texture) setBackgroundPicture(page, textureOf(doc, op.texture, page.background))
      if (op.hideGraphics !== undefined) hideBackgroundGraphics(doc, page, op.hideGraphics)
      if (op.all) for (const other of doc.pages) copyBackground(doc, page, other)
      return { op: op.op, page: page.id }
    }
    case 'applyTheme': {
      const from = op.theme ? THEMES.find((t) => t.name === op.theme)! : themeOf(doc)
      const next = JSON.parse(JSON.stringify(from)) as DocTheme
      if (op.name) next.name = op.name
      for (const [slot, value] of Object.entries(op.colors ?? {})) {
        if (!THEME_SLOTS.includes(slot as ThemeColorSlot))
          throw new OpError(`no theme colour "${slot}"`, 'op_rejected', {
            available: [...THEME_SLOTS],
          })
        next.colors[slot as ThemeColorSlot] = value
      }
      if (op.majorFont) next.fonts.major = op.majorFont
      if (op.minorFont) next.fonts.minor = op.minorFont
      applyTheme(doc, next)
      return { op: op.op }
    }
    case 'findReplace': {
      // an agent writes the text it saw: case counts unless it says otherwise (an e-mail
      // address in lower case is not the heading's word)
      const options = { matchCase: op.matchCase ?? true, wholeWords: !!op.wholeWords }
      const scope =
        op.page === undefined ? doc : { ...doc, pages: [doc.pages[pageIndex(doc, op.page)]!] }
      return { op: op.op, changed: replaceAll(scope, op.find, op.replace, options) }
    }
    case 'applyHeaderFooter': {
      const pages = op.page === undefined ? doc.pages : [doc.pages[pageIndex(doc, op.page)]!]
      for (const page of pages) {
        const now = footerOf(page)
        const options: FooterOptions = {
          date:
            op.date === undefined
              ? now.date
              : op.date === false
                ? false
                : op.date === 'auto'
                  ? { auto: true }
                  : { auto: false, text: op.date },
          number: op.slideNumber ?? now.number,
          footer: op.footer ?? now.footer,
          notOnTitle: op.notOnTitle ?? now.notOnTitle,
        }
        applyFooter(doc, [page], options)
      }
      return { op: op.op, changed: pages.length }
    }
    case 'addSection': {
      const section = addSection(doc, pageIndex(doc, op.page), op.name)
      return { op: op.op, created: section.id }
    }
    case 'renameSection': {
      const k = sectionIndex(doc, op.id)
      sectionRanges(doc)[k]!.section.name = op.name.trim()
      return { op: op.op, id: op.id }
    }
    case 'removeSection': {
      const k = sectionIndex(doc, op.id)
      if (op.withSlides && sectionRanges(doc)[k]!.pages.length >= doc.pages.length)
        throw new OpError('a document keeps at least one page')
      removeSection(doc, op.id, !!op.withSlides)
      return { op: op.op, id: op.id }
    }
    case 'moveSection': {
      const k = sectionIndex(doc, op.id)
      const by = op.dir === 'up' ? -1 : 1
      if (k + by < 0 || k + by >= sectionRanges(doc).length)
        throw new OpError(`the section is already the ${op.dir === 'up' ? 'first' : 'last'}`)
      moveSection(doc, op.id, by)
      return { op: op.op, id: op.id }
    }
    case 'setShowSettings': {
      // a deck as the editor sees it (several landscape pages without a kind too)
      if (resolveKind(doc) !== 'deck')
        throw new OpError('slide show settings are for a presentation')
      if (op.camera) {
        const camera = doc.recording?.camera
        if (!camera)
          throw new OpError('the presentation has no recorded talk with a camera picture')
        const { hidden, place, ...look } = op.camera
        setCameraLook(camera, { ...look, ...(place && { place: [place[0]!, place[1]!] }) })
        if (hidden)
          setCameraHidden(
            doc,
            hidden.map((page) => doc.pages[pageIndex(doc, page)]!.id),
          )
      }
      if (op.loop !== undefined) setShowLoop(doc, op.loop)
      // design_read shows the settings (`show`)
      return { op: op.op }
    }
    case 'removeRecording': {
      if (!doc.recording) throw new OpError('the presentation has no recorded talk')
      if (op.only === 'camera') {
        if (!doc.recording.camera) throw new OpError('the recorded talk has no camera picture')
        delete doc.recording.camera
      } else delete doc.recording
      return { op: op.op }
    }
  }
}
